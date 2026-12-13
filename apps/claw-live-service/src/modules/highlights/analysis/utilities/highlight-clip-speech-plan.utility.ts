// The pieces a clip is heard in, and what each costs and says. Pure: the manager does the I/O.

import { randomUUID } from 'node:crypto';

import {
  HIGHLIGHT_STT_COST_PREFIX,
  HIGHLIGHT_STT_FAILED_COST_PREFIX,
  HIGHLIGHT_STT_PIECE_MIN_MS,
  HIGHLIGHT_STT_REQUEST_PREFIX,
} from '../constants/highlight-analysis.constants';
import { HIGHLIGHT_CLIP_SPEECH_ID_KIND } from '../constants/highlight-clip-speech.constants';
import type {
  HighlightSpeechCostRow,
  HighlightTranscriptionOutcome,
} from '../types/highlight-analysis.types';
import { toHighlightOutcomeCostRows } from './highlight-transcribe-result.utility';

/**
 * The most pieces a clip of this length can make: a piece moves on at least 5 s except the last one.
 * The gateway bounds the speech calls of one clip by it, retries included.
 */
export function maxHighlightClipPieces(durationMs: number): number {
  return Math.ceil(Math.max(0, durationMs) / HIGHLIGHT_STT_PIECE_MIN_MS) + 1;
}

/** `hl:<job>:clip:<clip>:<piece>`: the id of one piece's speech request. */
export function highlightClipSpeechRequestId(jobId: string, clipId: string, index: number): string {
  return [HIGHLIGHT_STT_REQUEST_PREFIX, jobId, HIGHLIGHT_CLIP_SPEECH_ID_KIND, clipId, index].join(
    ':',
  );
}

/** The clip and piece of a request id this module built, or null for any other shape. */
export function parseHighlightClipSpeechRequestId(
  requestId: string,
): { jobId: string; clipId: string; index: number } | null {
  const [prefix, jobId, kind, clipId, index, ...extra] = requestId.split(':');
  const isClip =
    prefix === HIGHLIGHT_STT_REQUEST_PREFIX &&
    kind === HIGHLIGHT_CLIP_SPEECH_ID_KIND &&
    extra.length === 0 &&
    jobId !== undefined &&
    clipId !== undefined &&
    index !== undefined &&
    /^\d{1,3}$/u.test(index);
  return isClip ? { jobId, clipId, index: Number(index) } : null;
}

/**
 * Every cost row of one answer for a clip's piece. Keys name the clip and the piece
 * (`hl-stt:<job>:clip:<clip>:<piece>:<id>`), so a clip piece is never mistaken for a TRANSCRIBE piece
 * of the same number, and a blocked clip piece never marks a TRANSCRIBE piece blocked: a failed or
 * blocked call is `hl-stt-failed:` here.
 */
export function toHighlightClipCostRows(
  jobId: string,
  clipId: string,
  index: number,
  outcome: HighlightTranscriptionOutcome,
  latencyMs: number,
): HighlightSpeechCostRow[] {
  return toHighlightOutcomeCostRows(jobId, index, outcome, latencyMs).map((row) => {
    const prefix = row.succeeded ? HIGHLIGHT_STT_COST_PREFIX : HIGHLIGHT_STT_FAILED_COST_PREFIX;
    return {
      ...row,
      key: `${prefix}:${jobId}:${HIGHLIGHT_CLIP_SPEECH_ID_KIND}:${clipId}:${String(index)}:${randomUUID()}`,
    };
  });
}
