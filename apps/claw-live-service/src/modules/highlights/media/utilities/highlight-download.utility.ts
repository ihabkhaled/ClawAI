// The download's argv, its watchdog rules and its progress. Pure.

import { join } from 'node:path';

import { HighlightErrorCode } from '@claw/shared-types';

import { YTDLP_YOUTUBE_CLIENT_FALLBACKS } from '../../../sources/constants/server-pull.constants';
import { isYoutubeWatchUrl } from '../../../sources/utilities/server-pull-url.utility';
import { HIGHLIGHT_SOURCE_SECONDS_CEILING } from '../../contracts/constants/highlight-limits.constants';
import {
  HIGHLIGHT_DOWNLOAD_DIRECTORY_SLACK_BYTES,
  HIGHLIGHT_DOWNLOAD_FIT_PERCENT,
  HIGHLIGHT_DOWNLOAD_PROGRESS_CEILING,
  HIGHLIGHT_DOWNLOAD_STALL_MS,
  HIGHLIGHT_DOWNLOAD_WIRE_SLACK_BYTES,
  HIGHLIGHT_YTDLP_DOWNLOAD_ARGS,
  HIGHLIGHT_YTDLP_EXPECTED_SIZE_FILE,
  HIGHLIGHT_YTDLP_EXPECTED_SIZE_TEMPLATE,
  HIGHLIGHT_YTDLP_HAS_PICTURE,
  HIGHLIGHT_YTDLP_MEASURED_PROBE_TEMPLATE,
  HIGHLIGHT_YTDLP_MERGED_AUDIO,
  HIGHLIGHT_YTDLP_MERGED_VIDEO,
  HIGHLIGHT_YTDLP_NO_YOUTUBE_ARGS,
  HIGHLIGHT_YTDLP_OUTPUT_TEMPLATE,
  HIGHLIGHT_YTDLP_PROBE_ARGS,
  HIGHLIGHT_YTDLP_PROBE_TEMPLATE,
  HIGHLIGHT_YTDLP_SAFETY_ARGS,
  HIGHLIGHT_YTDLP_SINGLE_FILE,
  HIGHLIGHT_YTDLP_SORT_SUFFIX,
} from '../constants/highlight-ytdlp.constants';
import type {
  HighlightWatchdogLimits,
  HighlightWatchdogSample,
  HighlightWatchdogState,
  HighlightWatchdogVerdict,
} from '../types/highlight-media-module.types';
import { isHighlightMeasuredDurationUrl } from './highlight-duration.utility';

/** The player clients tried in order; only YouTube has fallbacks (no cookies, no accounts). */
export function highlightYtdlpVariants(watchUrl: string): ReadonlyArray<readonly string[]> {
  return isYoutubeWatchUrl(watchUrl) ? [[], ...YTDLP_YOUTUBE_CLIENT_FALLBACKS] : [[]];
}

function safetyArgs(blockYoutube: boolean | undefined): readonly string[] {
  return blockYoutube === true
    ? [...HIGHLIGHT_YTDLP_SAFETY_ARGS, ...HIGHLIGHT_YTDLP_NO_YOUTUBE_ARGS]
    : HIGHLIGHT_YTDLP_SAFETY_ARGS;
}

function formatChoice(filters: string): string {
  return `${HIGHLIGHT_YTDLP_MERGED_VIDEO}${filters}${HIGHLIGHT_YTDLP_MERGED_AUDIO}/${HIGHLIGHT_YTDLP_SINGLE_FILE}${filters}`;
}

/** Formats whose stated size or bit rate keeps `durationMs` of video under `maxBytes`. */
function fitFilter(maxBytes: bigint, durationMs: number): string {
  const bytes = (maxBytes * HIGHLIGHT_DOWNLOAD_FIT_PERCENT) / 100n;
  // bytes * 8 bits over milliseconds is kilobits per second, yt-dlp's unit for `tbr`.
  const kbps = (bytes * 8n) / BigInt(Math.ceil(durationMs));
  return `[filesize<=?${bytes.toString()}][tbr<=?${kbps.toString()}]`;
}

/**
 * What yt-dlp may pick, best first: a picture that fits the size cap (when the length is known),
 * any picture, then anything (so an audio-only source is still read and refused by name). A site
 * that states no bit rate passes the size filter; the byte cap itself still stops it.
 */
function formatSelector(fit: string | null): string {
  const fitting = fit === null ? [] : [formatChoice(`${HIGHLIGHT_YTDLP_HAS_PICTURE}${fit}`)];
  return [...fitting, formatChoice(HIGHLIGHT_YTDLP_HAS_PICTURE), formatChoice('')].join('/');
}

function formatArgs(maxHeight: number, fit: string | null = null): string[] {
  return [
    '--format',
    formatSelector(fit),
    '--format-sort',
    `res:${String(Math.trunc(maxHeight))}${HIGHLIGHT_YTDLP_SORT_SUFFIX}`,
  ];
}

/** `--` ends the options, so the URL can never be read as one. */
export function highlightProbeArgs(request: {
  proxyUrl: string;
  watchUrl: string;
  maxHeight: number;
  variant: readonly string[];
  blockYoutube?: boolean;
}): string[] {
  return [
    '--proxy',
    request.proxyUrl,
    ...safetyArgs(request.blockYoutube),
    ...HIGHLIGHT_YTDLP_PROBE_ARGS,
    '--print',
    isHighlightMeasuredDurationUrl(request.watchUrl)
      ? HIGHLIGHT_YTDLP_MEASURED_PROBE_TEMPLATE
      : HIGHLIGHT_YTDLP_PROBE_TEMPLATE,
    ...formatArgs(request.maxHeight),
    ...request.variant,
    '--',
    request.watchUrl,
  ];
}

export function highlightDownloadArgs(request: {
  proxyUrl: string;
  watchUrl: string;
  directory: string;
  maxBytes: bigint;
  maxHeight: number;
  durationMs?: number;
  variant: readonly string[];
  blockYoutube?: boolean;
}): string[] {
  const { durationMs = 0 } = request;
  const fit = durationMs > 0 ? fitFilter(request.maxBytes, durationMs) : null;
  return [
    '--proxy',
    request.proxyUrl,
    ...safetyArgs(request.blockYoutube),
    ...HIGHLIGHT_YTDLP_DOWNLOAD_ARGS,
    // Only enforced when a size is announced; the watchdog and the wire cap are the real limits.
    '--max-filesize',
    request.maxBytes.toString(),
    '--match-filters',
    `!is_live & duration<=?${String(HIGHLIGHT_SOURCE_SECONDS_CEILING)}`,
    ...formatArgs(request.maxHeight, fit),
    '--print-to-file',
    HIGHLIGHT_YTDLP_EXPECTED_SIZE_TEMPLATE,
    join(request.directory, HIGHLIGHT_YTDLP_EXPECTED_SIZE_FILE),
    '--paths',
    request.directory,
    '--output',
    HIGHLIGHT_YTDLP_OUTPUT_TEMPLATE,
    ...request.variant,
    '--',
    request.watchUrl,
  ];
}

/** Bytes that may arrive for a download capped at `maxBytes`. */
export function highlightWireCap(maxBytes: bigint): bigint {
  return maxBytes + maxBytes / 10n + HIGHLIGHT_DOWNLOAD_WIRE_SLACK_BYTES;
}

/**
 * One watchdog tick: too little free space, a folder past twice the cap, or no new byte on disk or
 * on the wire for the stall limit.
 */
export function judgeHighlightDownload(
  state: HighlightWatchdogState,
  sample: HighlightWatchdogSample,
  limits: HighlightWatchdogLimits,
): HighlightWatchdogVerdict {
  const progressKey = `${sample.directoryBytes.toString()}:${sample.wireBytes.toString()}`;
  const next = progressKey === state.progressKey ? state : { progressKey, progressAt: sample.now };
  const verdict = (errorCode: HighlightErrorCode | null): HighlightWatchdogVerdict => ({
    state: next,
    errorCode,
  });
  if (sample.freeBytes !== null && sample.freeBytes < limits.minFreeBytes) {
    return verdict(HighlightErrorCode.HIGHLIGHT_DISK_UNAVAILABLE);
  }
  const folderCap = limits.maxBytes * 2n + BigInt(HIGHLIGHT_DOWNLOAD_DIRECTORY_SLACK_BYTES);
  if (sample.directoryBytes > folderCap) {
    return verdict(HighlightErrorCode.HIGHLIGHT_SOURCE_TOO_LARGE);
  }
  return sample.now - next.progressAt >= HIGHLIGHT_DOWNLOAD_STALL_MS
    ? verdict(HighlightErrorCode.HIGHLIGHT_SOURCE_STALLED)
    : verdict(null);
}

/**
 * How far a download is: the bytes in its folder against the size yt-dlp wrote down. Null while
 * the site gave no size (`NA`). Never above the ceiling: only a verified file is done.
 */
export function highlightDownloadProgress(
  directoryBytes: bigint,
  expectedSize: string | null,
): number | null {
  const expected = Number((expectedSize ?? '').split('\n', 1)[0]);
  const known = Number.isFinite(expected) && expected > 0;
  return known
    ? Math.min(Number(directoryBytes) / expected, HIGHLIGHT_DOWNLOAD_PROGRESS_CEILING)
    : null;
}
