// Reads the one JSON line the yt-dlp probe prints. Every value in it is untrusted.

import { HighlightErrorCode } from '@claw/shared-types';

import { YTDLP_LIVE_EXTRACTOR_PATTERN } from '../../../sources/constants/recorded-video.constants';
import {
  HIGHLIGHT_AUDIO_ONLY_EXTENSIONS,
  HIGHLIGHT_FINISHED_LIVE_STATUSES,
  HIGHLIGHT_LIVE_STATUS_ERRORS,
  HIGHLIGHT_PROBE_TITLE_MAX_CHARS,
  HIGHLIGHT_RECORDED_LIVE_NAMED_EXTRACTORS,
  HIGHLIGHT_TITLE_SPACES_PATTERN,
  HIGHLIGHT_TITLE_UNSAFE_PATTERN,
} from '../constants/highlight-source.constants';
import { HIGHLIGHT_YTDLP_MAX_OUTPUT_BYTES } from '../constants/highlight-ytdlp.constants';
import { highlightYtdlpProbeSchema } from '../schemas/highlight-ytdlp-probe.schema';
import type {
  HighlightProbeInfo,
  HighlightProbeParseResult,
  HighlightProbeRefusal,
} from '../types/highlight-media-module.types';

/** One line of plain text, at most HIGHLIGHT_PROBE_TITLE_MAX_CHARS code points; null when empty. */
export function cleanHighlightTitle(title: string | null | undefined): string | null {
  const line = (title ?? '')
    .replace(HIGHLIGHT_TITLE_UNSAFE_PATTERN, ' ')
    .replace(HIGHLIGHT_TITLE_SPACES_PATTERN, ' ')
    .trim();
  const cut = [...line].slice(0, HIGHLIGHT_PROBE_TITLE_MAX_CHARS).join('').trim();
  return cut === '' ? null : cut;
}

function refused(errorCode: HighlightErrorCode): HighlightProbeRefusal {
  return { facts: null, errorCode };
}

function parseJson(line: string): unknown {
  try {
    return JSON.parse(line);
  } catch {
    return null;
  }
}

function positive(value: number | null | undefined): number | null {
  return typeof value === 'number' && value > 0 ? value : null;
}

/** The site's size for the chosen formats, else bit rate times length. */
function reportedBytes(
  size: number | null | undefined,
  approximate: number | null | undefined,
  kilobitsPerSecond: number | null | undefined,
  seconds: number,
): number | null {
  const rate = positive(kilobitsPerSecond);
  return positive(size) ?? positive(approximate) ?? (rate === null ? null : rate * 125 * seconds);
}

/**
 * Sound only: said so by the codec, or no codec named and either a stated width of 0 (the format
 * choice takes every other format first) or an audio file ending with no frame size. An absent
 * width says nothing: that is only incomplete metadata.
 */
function isAudioOnly(info: HighlightProbeInfo): boolean {
  if (info.vcodec === 'none') return true;
  if ((info.vcodec ?? '') !== '') return false;
  if (info.width === 0) return true;
  const frameless = positive(info.width) === null && positive(info.height) === null;
  return frameless && HIGHLIGHT_AUDIO_ONLY_EXTENSIONS.has(info.ext ?? '');
}

/** A live room read by a live extractor: its name says live and no finished state says otherwise. */
function isLiveRoom(info: HighlightProbeInfo): boolean {
  const extractor = info.extractor_key ?? '';
  return (
    !HIGHLIGHT_FINISHED_LIVE_STATUSES.has(info.live_status ?? '') &&
    !HIGHLIGHT_RECORDED_LIVE_NAMED_EXTRACTORS.has(extractor) &&
    YTDLP_LIVE_EXTRACTOR_PATTERN.test(extractor)
  );
}

/** Why this is not a finished video, whatever its length; null when it may be one. */
function refusal(info: HighlightProbeInfo): HighlightErrorCode | null {
  const liveError = new Map(Object.entries(HIGHLIGHT_LIVE_STATUS_ERRORS)).get(
    info.live_status ?? '',
  );
  if (liveError !== undefined) return liveError;
  if (info.is_live === true) return HighlightErrorCode.HIGHLIGHT_SOURCE_IS_LIVE;
  if (info._type === 'url' || info._type === 'playlist') {
    return HighlightErrorCode.HIGHLIGHT_SOURCE_UNSUPPORTED;
  }
  if (isAudioOnly(info)) return HighlightErrorCode.HIGHLIGHT_SOURCE_NO_VIDEO;
  return isLiveRoom(info) ? HighlightErrorCode.HIGHLIGHT_SOURCE_UNSUPPORTED : null;
}

/**
 * A finished video with a length, or why not. More than one line is a playlist or a channel.
 * `measuredSeconds` stands in for a length the page does not state (ADR-273); with neither the
 * answer says `needsDuration` and the source is unsupported.
 */
export function parseHighlightProbeOutput(
  output: string,
  maxSeconds: number,
  measuredSeconds?: number,
): HighlightProbeParseResult {
  // The wrapper already caps the output; this keeps the reader safe on its own.
  if (output.length > HIGHLIGHT_YTDLP_MAX_OUTPUT_BYTES) {
    return refused(HighlightErrorCode.HIGHLIGHT_SOURCE_FAILED);
  }
  const lines = output.split('\n').filter((line) => line.trim() !== '');
  const [line, ...more] = lines;
  if (line === undefined) return refused(HighlightErrorCode.HIGHLIGHT_SOURCE_FAILED);
  if (more.length > 0) return refused(HighlightErrorCode.HIGHLIGHT_SOURCE_UNSUPPORTED);
  const parsed = highlightYtdlpProbeSchema.safeParse(parseJson(line));
  if (!parsed.success) return refused(HighlightErrorCode.HIGHLIGHT_SOURCE_FAILED);
  const info = parsed.data;
  const refusedFor = refusal(info);
  if (refusedFor !== null) return refused(refusedFor);
  const seconds = positive(info.duration) ?? positive(measuredSeconds);
  if (seconds === null) {
    return { ...refused(HighlightErrorCode.HIGHLIGHT_SOURCE_UNSUPPORTED), needsDuration: true };
  }
  if (seconds > maxSeconds) return refused(HighlightErrorCode.HIGHLIGHT_SOURCE_TOO_LONG);
  return {
    errorCode: null,
    facts: {
      durationMs: Math.ceil(seconds * 1000),
      title: cleanHighlightTitle(info.title),
      width: positive(info.width),
      height: positive(info.height),
      reportedBytes: reportedBytes(info.filesize, info.filesize_approx, info.tbr, seconds),
    },
  };
}
