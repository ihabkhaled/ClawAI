import { isIP } from 'node:net';

import { MediaLinkFailureCode } from '@claw/shared-types';

import { cleanHighlightText } from '../../highlights/research/utilities/highlight-untrusted-text.utility';
import { YTDLP_LIVE_EXTRACTOR_PATTERN } from '../../sources/constants/recorded-video.constants';
import { isYoutubeWatchUrl } from '../../sources/utilities/server-pull-url.utility';
import {
  MEDIA_LINK_DESCRIPTION_MAX_CHARS,
  MEDIA_LINK_IMAGE_EXTENSIONS,
  MEDIA_LINK_MAX_TAGS,
  MEDIA_LINK_PRIVATE_HOST_SUFFIXES,
  MEDIA_LINK_TAG_MAX_CHARS,
  MEDIA_LINK_THUMBNAIL_MAX_CHARS,
  MEDIA_LINK_TITLE_MAX_CHARS,
  MEDIA_LINK_UPLOADER_MAX_CHARS,
} from '../constants/media-link.constants';
import { MEDIA_LINK_NO_VIDEO_PATTERN } from '../constants/media-link-ytdlp.constants';
import { MediaLinkError } from '../errors/media-link.error';
import { mediaLinkEntrySchema, mediaLinkInfoSchema } from '../schemas/media-link-info.schema';
import type {
  MediaLinkFacts,
  MediaLinkInfo,
  MediaLinkMediaFields,
} from '../types/media-link.types';
import { classifyMediaLinkFailure } from './media-link-failure.utility';

export function parseMediaLinkInfo(stdout: string): MediaLinkInfo | null {
  try {
    const parsed = mediaLinkInfoSchema.safeParse(JSON.parse(stdout));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/**
 * A picture address a browser may be given: public-looking https only. This service never fetches
 * it, and an address, a local name or a credential never passes.
 */
export function safeThumbnailUrl(raw: string | undefined): string | null {
  if (raw === undefined || raw.length > MEDIA_LINK_THUMBNAIL_MAX_CHARS) return null;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  const host = url.hostname.toLowerCase();
  const plain = url.protocol === 'https:' && url.username === '' && url.password === '';
  const named =
    host.includes('.') &&
    !host.startsWith('[') &&
    isIP(host) === 0 &&
    !MEDIA_LINK_PRIVATE_HOST_SUFFIXES.some((suffix) => host.endsWith(suffix));
  return plain && url.port === '' && named ? url.href : null;
}

function entriesOf(info: MediaLinkInfo): MediaLinkMediaFields[] {
  return (info.entries ?? []).flatMap((entry) => {
    const parsed = mediaLinkEntrySchema.safeParse(entry);
    return parsed.success ? [parsed.data] : [];
  });
}

/** A channel, profile or playlist page: links to other pages, not one post. */
function isListing(info: MediaLinkInfo): boolean {
  return (
    info._type === 'playlist' &&
    entriesOf(info).some((entry) => entry._type === 'url' || entry._type === 'url_transparent')
  );
}

function isLive(info: MediaLinkInfo): boolean {
  const status = info.live_status ?? '';
  // A live extractor with no length is a live room, never a recorded video (as Live reads it).
  const liveRoom =
    info.duration === undefined &&
    YTDLP_LIVE_EXTRACTOR_PATTERN.test(info.extractor_key ?? '') &&
    status !== 'was_live' &&
    status !== 'not_live';
  const states = ['is_live', 'is_upcoming', 'post_live'];
  return info.is_live === true || states.includes(status) || liveRoom;
}

/**
 * No length means an image or text post, unless the tool said why it saw no video. Every YouTube
 * page is a video, so there it always means a failed read.
 */
function assertPost(watchUrl: string, lines: readonly string[]): void {
  if (isYoutubeWatchUrl(watchUrl)) {
    throw new MediaLinkError(classifyMediaLinkFailure(watchUrl, lines));
  }
  const code = classifyMediaLinkFailure(
    watchUrl,
    lines.filter((line) => !MEDIA_LINK_NO_VIDEO_PATTERN.test(line)),
  );
  if (code !== MediaLinkFailureCode.UNAVAILABLE) throw new MediaLinkError(code);
}

/** A length, formats or a non-picture address mean there is a video, known length or not. */
function holdsVideo(one: MediaLinkMediaFields): boolean {
  const direct = one.url !== undefined && !MEDIA_LINK_IMAGE_EXTENSIONS.has(one.ext ?? '');
  return (one.duration ?? 0) > 0 || (one.formats?.length ?? 0) > 0 || direct;
}

/**
 * The picture of a post with no video (a carousel gives its first picture). Null for a video, even
 * one of unknown length: its poster is not the post.
 */
export function mediaLinkImageUrl(info: MediaLinkInfo): string | null {
  if (info._type === 'playlist') {
    return safeThumbnailUrl(entriesOf(info).find((entry) => !holdsVideo(entry))?.thumbnail);
  }
  return holdsVideo(info) ? null : safeThumbnailUrl(info.thumbnail);
}

function tagsOf(info: MediaLinkInfo): string[] {
  return (info.tags ?? [])
    .slice(0, MEDIA_LINK_MAX_TAGS)
    .flatMap((tag) =>
      typeof tag === 'string' ? [cleanHighlightText(tag, MEDIA_LINK_TAG_MAX_CHARS)] : [],
    )
    .filter((tag) => tag !== '');
}

/** What the link says about itself, cleaned and capped; throws for what cannot be described. */
export function readMediaLinkFacts(
  watchUrl: string,
  info: MediaLinkInfo,
  lines: readonly string[],
): MediaLinkFacts {
  if (isListing(info)) throw new MediaLinkError(MediaLinkFailureCode.UNAVAILABLE);
  if (isLive(info)) throw new MediaLinkError(MediaLinkFailureCode.LIVE_STREAM);
  const durationSeconds =
    info.duration === undefined || info.duration <= 0 ? null : Math.ceil(info.duration);
  if (durationSeconds === null) assertPost(watchUrl, lines);
  const uploader = cleanHighlightText(
    info.uploader ?? info.channel ?? '',
    MEDIA_LINK_UPLOADER_MAX_CHARS,
  );
  const facts: MediaLinkFacts = {
    title: cleanHighlightText(info.title ?? '', MEDIA_LINK_TITLE_MAX_CHARS),
    description: cleanHighlightText(info.description ?? '', MEDIA_LINK_DESCRIPTION_MAX_CHARS),
    uploader: uploader === '' ? null : uploader,
    tags: tagsOf(info),
    durationSeconds,
    thumbnailUrl: safeThumbnailUrl(info.thumbnail ?? entriesOf(info)[0]?.thumbnail),
  };
  if (facts.title === '' && facts.description === '' && facts.thumbnailUrl === null) {
    throw new MediaLinkError(MediaLinkFailureCode.UNAVAILABLE);
  }
  return facts;
}
