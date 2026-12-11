import {
  BLUESKY_PLAYLIST_MAX_LINES,
  HLS_LANGUAGE_ATTRIBUTE,
  HLS_SUBTITLE_TAG,
  HLS_SUBTITLE_TYPE,
  HLS_URI_ATTRIBUTE,
} from '../constants/platform-transcript.constants';
import type { PlatformContentContext } from '../types/platform-content.types';
import type { PlatformCaptionList, PlatformCaptionTrack } from '../types/platform-transcript.types';
import { fetchCaptionText, pickCaptionTrack } from '../utilities/transcript.utility';

function playlistLines(body: string): string[] {
  return body
    .split('\n', BLUESKY_PLAYLIST_MAX_LINES)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
}

/** `#EXT-X-MEDIA:TYPE=SUBTITLES,...,URI="subtitles/en.m3u8"`, resolved against the master playlist. */
function subtitleRendition(line: string, base: string): PlatformCaptionTrack[] {
  const uri = HLS_URI_ATTRIBUTE.exec(line)?.[1];
  return line.startsWith(HLS_SUBTITLE_TAG) && line.includes(HLS_SUBTITLE_TYPE) && uri !== undefined
    ? [{ url: new URL(uri, base).href, language: HLS_LANGUAGE_ATTRIBUTE.exec(line)?.[1] }]
    : [];
}

/**
 * The captions of a Bluesky video: its public HLS master playlist names a subtitle playlist, which names the
 * WebVTT file. Only playlists and captions are fetched, never a video segment.
 */
export async function blueskyCaptionTracks(
  ctx: PlatformContentContext,
  playlistUrl: string,
): Promise<PlatformCaptionList> {
  const master = await fetchCaptionText(ctx, playlistUrl);
  if (typeof master !== 'string') {
    return master;
  }
  const chosen = pickCaptionTrack(
    playlistLines(master).flatMap((line) => subtitleRendition(line, playlistUrl)),
  );
  if (chosen === undefined) {
    return [];
  }
  const media = await fetchCaptionText(ctx, chosen.url);
  if (typeof media !== 'string') {
    return media;
  }
  const files = playlistLines(media).filter((line) => !line.startsWith('#'));
  const [first] = files;
  return first === undefined
    ? []
    : [
        {
          url: new URL(first, chosen.url).href,
          language: chosen.language,
          partial: files.length > 1,
        },
      ];
}
