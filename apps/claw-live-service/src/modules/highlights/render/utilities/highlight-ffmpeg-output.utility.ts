import {
  HIGHLIGHT_FFMPEG_PROGRESS_PATTERN,
  HIGHLIGHT_LOUDNESS_LIMITS,
  HIGHLIGHT_LOUDNESS_TAIL_CHARS,
} from '../constants/highlight-ffmpeg.constants';
import { highlightLoudnessReportSchema } from '../schemas/highlight-loudness.schema';
import type { HighlightLoudnessMeasurement } from '../types/highlight-render.types';

// What ffmpeg prints is untrusted: with a hostile source it can echo anything. Only bounded,
// anchored matches and clamped finite numbers leave these two readers.

/** How far an encode of `durationMs` is (0..1), from one `-progress` line, or null. */
export function highlightProgressFraction(line: string, durationMs: number): number | null {
  const match = HIGHLIGHT_FFMPEG_PROGRESS_PATTERN.exec(line);
  return match === null || durationMs <= 0
    ? null
    : Math.min(1, Math.max(0, Number(match[1]) / 1000 / durationMs));
}

function clamped(value: string, limits: { min: number; max: number }): number | null {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? Math.min(limits.max, Math.max(limits.min, parsed)) : null;
}

/**
 * The first pass's JSON, which loudnorm prints last, or null. Silence measures as `-inf`: null, and
 * the level is then left alone.
 */
export function highlightLoudnessMeasurement(stderr: string): HighlightLoudnessMeasurement | null {
  const tail = stderr.slice(-HIGHLIGHT_LOUDNESS_TAIL_CHARS);
  const start = tail.lastIndexOf('{');
  const end = tail.indexOf('}', start);
  if (start === -1 || end === -1) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(tail.slice(start, end + 1));
  } catch {
    return null;
  }
  const report = highlightLoudnessReportSchema.safeParse(raw);
  if (!report.success) return null;
  const limits = HIGHLIGHT_LOUDNESS_LIMITS;
  const integrated = clamped(report.data.input_i, limits.integrated);
  const truePeak = clamped(report.data.input_tp, limits.truePeak);
  const range = clamped(report.data.input_lra, limits.range);
  const threshold = clamped(report.data.input_thresh, limits.threshold);
  const offset = clamped(report.data.target_offset, limits.offset);
  return integrated === null ||
    truePeak === null ||
    range === null ||
    threshold === null ||
    offset === null
    ? null
    : { integrated, truePeak, range, threshold, offset };
}
