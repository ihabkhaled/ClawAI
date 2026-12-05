// The argument lists. Argv only, never a shell. `--` ends the options before the one URL, which is
// the canonical one the registry built. `--proxy` (the egress guard) is added by the tool manager.

import { MediaLinkCaptionSource } from '@claw/shared-types';

import {
  HIGHLIGHT_YTDLP_NO_YOUTUBE_ARGS,
  HIGHLIGHT_YTDLP_SAFETY_ARGS,
} from '../../highlights/media/constants/highlight-ytdlp.constants';
import { highlightFfmpegInput } from '../../highlights/media/utilities/highlight-ffmpeg-args.utility';
import { YTDLP_RECORDED_DOWNLOAD_ARGS } from '../../sources/constants/recorded-video.constants';
import {
  MEDIA_LINK_CAPTION_ARGS,
  MEDIA_LINK_DOWNLOAD_ARGS,
  MEDIA_LINK_PROBE_ARGS,
} from '../constants/media-link-ytdlp.constants';
import type { MediaLinkCaptionTrack } from '../types/media-link.types';

export function mediaLinkProbeArgs(watchUrl: string, variant: readonly string[]): string[] {
  return [...HIGHLIGHT_YTDLP_SAFETY_ARGS, ...MEDIA_LINK_PROBE_ARGS, ...variant, '--', watchUrl];
}

export function mediaLinkCaptionArgs(request: {
  infoPath: string;
  directory: string;
  track: MediaLinkCaptionTrack;
}): string[] {
  const manual = request.track.source === MediaLinkCaptionSource.MANUAL;
  return [
    ...HIGHLIGHT_YTDLP_SAFETY_ARGS,
    ...MEDIA_LINK_CAPTION_ARGS,
    manual ? '--write-subs' : '--write-auto-subs',
    '--sub-langs',
    request.track.key,
    '--paths',
    request.directory,
    '--load-info-json',
    request.infoPath,
  ];
}

/** The safety flags come after the recorded profile, so they win where both say something. */
export function mediaLinkDownloadArgs(request: {
  watchUrl: string;
  directory: string;
  maxSeconds: number;
  variant: readonly string[];
  blockYoutube?: boolean;
}): string[] {
  return [
    ...YTDLP_RECORDED_DOWNLOAD_ARGS,
    ...HIGHLIGHT_YTDLP_SAFETY_ARGS,
    ...(request.blockYoutube === true ? HIGHLIGHT_YTDLP_NO_YOUTUBE_ARGS : []),
    ...MEDIA_LINK_DOWNLOAD_ARGS,
    '--match-filters',
    `!is_live & duration<=?${String(Math.trunc(request.maxSeconds))}`,
    '--paths',
    request.directory,
    ...request.variant,
    '--',
    request.watchUrl,
  ];
}

/** Joins scanned local files without re-encoding; two inputs are picture then sound. */
export function mediaLinkFfmpegArgs(inputs: readonly string[], output: string): string[] {
  const maps = inputs.length > 1 ? ['-map', '0:v:0', '-map', '1:a:0'] : [];
  const faststart = output.endsWith('.mp4') ? ['-movflags', '+faststart'] : [];
  return [
    '-nostdin',
    '-v',
    'error',
    ...inputs.flatMap((input) => highlightFfmpegInput(input)),
    ...maps,
    '-c',
    'copy',
    ...faststart,
    '-y',
    output,
  ];
}
