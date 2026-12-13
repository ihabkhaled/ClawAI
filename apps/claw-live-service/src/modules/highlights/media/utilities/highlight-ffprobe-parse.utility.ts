// Reads ffprobe's JSON about a local file. The numbers come from untrusted media.

import { HighlightErrorCode } from '@claw/shared-types';

import { HighlightError } from '../../contracts/errors/highlight.error';
import type { HighlightMediaFileInfo } from '../../contracts/types/highlight-media.types';
import { HIGHLIGHT_FFPROBE_MAX_OUTPUT_BYTES } from '../constants/highlight-ffmpeg.constants';
import { highlightFfprobeSchema } from '../schemas/highlight-ffprobe.schema';

function unreadable(): HighlightError {
  return new HighlightError(HighlightErrorCode.HIGHLIGHT_SOURCE_UNREADABLE);
}

function parseJson(output: string): unknown {
  try {
    return JSON.parse(output);
  } catch {
    return null;
  }
}

/** `30000/1001` as a number; null when it is not a positive ratio. */
export function highlightFrameRate(ratio: string | undefined): number | null {
  const [top, bottom] = (ratio ?? '').split('/', 2);
  const rate = Number(top) / Number(bottom ?? '1');
  return Number.isFinite(rate) && rate > 0 ? rate : null;
}

/** `HH:MM:SS.fraction` (a Matroska `DURATION` tag) in milliseconds; null when it is not one. */
function tagMs(tag: string | undefined): number | null {
  const parts = (tag ?? '').split(':');
  const isNumber = (part: string): boolean =>
    /^[\d.]{1,20}$/u.test(part) && Number.isFinite(Number(part));
  if (parts.length !== 3 || !parts.every(isNumber)) return null;
  const [hours, minutes, seconds] = parts.map(Number);
  if (hours === undefined || minutes === undefined || seconds === undefined) return null;
  if (minutes >= 60 || seconds >= 60) return null;
  return Math.round((hours * 3600 + minutes * 60 + seconds) * 1000);
}

/** A stream's stated length: its own duration, else its `DURATION` tag; null when neither is a positive number. */
function streamMs(
  stream: { duration?: string; tags?: { DURATION?: string } } | undefined,
): number | null {
  if (stream === undefined) return null;
  const seconds = Number(stream.duration);
  const ms =
    stream.duration !== undefined && Number.isFinite(seconds)
      ? Math.round(seconds * 1000)
      : tagMs(stream.tags?.DURATION);
  return ms !== null && ms > 0 ? ms : null;
}

/**
 * The facts of the first real video stream and the first audio stream. A cover picture is not a
 * video. Width and height are as displayed (a quarter-turn rotation swaps them).
 */
export function parseHighlightFfprobe(output: string, bytes: bigint): HighlightMediaFileInfo {
  // The wrapper already caps the output; this keeps the reader safe on its own.
  if (output.length > HIGHLIGHT_FFPROBE_MAX_OUTPUT_BYTES) throw unreadable();
  const parsed = highlightFfprobeSchema.safeParse(parseJson(output));
  if (!parsed.success) throw unreadable();
  const { streams, format } = parsed.data;
  const seconds = Number(format.duration);
  if (!Number.isFinite(seconds) || seconds <= 0) throw unreadable();
  const video = streams.find(
    (stream) => stream.codec_type === 'video' && stream.disposition?.attached_pic !== 1,
  );
  const audio = streams.find((stream) => stream.codec_type === 'audio');
  const rotation = video?.side_data_list?.find((entry) => entry.rotation !== undefined)?.rotation;
  const sideways = Math.abs((rotation ?? 0) % 180) === 90;
  const width = video?.width ?? null;
  const height = video?.height ?? null;
  return {
    durationMs: Math.round(seconds * 1000),
    width: sideways ? height : width,
    height: sideways ? width : height,
    formatName: format.format_name ?? null,
    framesPerSecond: highlightFrameRate(video?.avg_frame_rate),
    videoCodec: video?.codec_name ?? null,
    audioCodec: audio?.codec_name ?? null,
    hasVideo: video !== undefined,
    hasAudio: audio !== undefined,
    bytes,
    videoDurationMs: streamMs(video),
    audioDurationMs: streamMs(audio),
  };
}
