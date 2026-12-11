import { PLATFORM_CONTENT_ACCEPT_JSON } from '../constants/platform-content.constants';
import {
  DAILYMOTION_API_HOST,
  DAILYMOTION_AUTO_SUFFIX,
  DAILYMOTION_CAPTION_HOSTS,
  VIMEO_CAPTION_HOST,
  VIMEO_PLAYER_HOST,
  VIMEO_PLAYER_ORIGIN,
} from '../constants/platform-transcript.constants';
import type {
  PlatformCaptionList,
  PlatformCaptionSource,
  PlatformCaptionTrack,
} from '../types/platform-transcript.types';
import { fetchCaptionText } from '../utilities/transcript.utility';
import { asArray, asRecord, asString, parseJson } from './social-json.util';

function vimeoTrack(node: unknown): PlatformCaptionTrack[] {
  const track = asRecord(node);
  const url = asString(track?.['url']);
  if (url === undefined) {
    return [];
  }
  const language = asString(track?.['lang']);
  const provenance = asString(track?.['provenance']) ?? '';
  return [
    {
      url: new URL(url, VIMEO_PLAYER_ORIGIN).href,
      language,
      automatic: language?.includes('autogen') === true || provenance.startsWith('ai_'),
    },
  ];
}

/**
 * Vimeo: the config its own embedded player reads without a sign-in lists the text tracks. A video that may not
 * be embedded or is private answers with a refusal, and stays one.
 */
export const VIMEO_CAPTIONS: PlatformCaptionSource = {
  hosts: [VIMEO_PLAYER_HOST, VIMEO_CAPTION_HOST],
  async tracks(match, ctx): Promise<PlatformCaptionList> {
    const id = encodeURIComponent(match.params['id'] ?? '');
    const body = await fetchCaptionText(
      ctx,
      `${VIMEO_PLAYER_ORIGIN}/video/${id}/config`,
      PLATFORM_CONTENT_ACCEPT_JSON,
    );
    if (typeof body !== 'string') {
      return body;
    }
    const request = asRecord(asRecord(parseJson(body))?.['request']);
    return asArray(request?.['text_tracks']).flatMap((node) => vimeoTrack(node));
  },
};

function dailymotionTrack(node: unknown): PlatformCaptionTrack[] {
  const track = asRecord(node);
  const url = asString(track?.['url']);
  if (url === undefined) {
    return [];
  }
  const language = asString(track?.['language']);
  const automatic = language?.endsWith(DAILYMOTION_AUTO_SUFFIX) === true;
  return [
    {
      url,
      language: automatic ? language.slice(0, -DAILYMOTION_AUTO_SUFFIX.length) : language,
      automatic,
    },
  ];
}

/** Dailymotion: the documented public Data API `/video/<id>/subtitles`, no key. */
export const DAILYMOTION_CAPTIONS: PlatformCaptionSource = {
  hosts: [DAILYMOTION_API_HOST, ...DAILYMOTION_CAPTION_HOSTS],
  async tracks(match, ctx): Promise<PlatformCaptionList> {
    const id = encodeURIComponent(match.params['id'] ?? '');
    const body = await fetchCaptionText(
      ctx,
      `https://${DAILYMOTION_API_HOST}/video/${id}/subtitles?fields=language,url`,
      PLATFORM_CONTENT_ACCEPT_JSON,
    );
    return typeof body === 'string'
      ? asArray(asRecord(parseJson(body))?.['list']).flatMap((node) => dailymotionTrack(node))
      : body;
  },
};
