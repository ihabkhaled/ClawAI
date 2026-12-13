// How many platform-paid calls the quality wave of 2026-12-13 makes, from one place. COPY plans its
// research units with `highlightClipResearchCount`, and the estimate the user approves prices the other
// counts with the same functions, so the quote and the work cannot drift apart. Sizes are in
// `constants/highlight-model-call.constants.ts`.

import {
  HIGHLIGHT_CAPTION_CORRECTION_CALL_LINES,
  HIGHLIGHT_CAPTION_LINE_SECONDS,
  HIGHLIGHT_OBSERVE_CALL_SHEETS,
  HIGHLIGHT_PLATFORM_MS_PER_SECOND,
  HIGHLIGHT_REHEAR_PIECE_SECONDS,
  HIGHLIGHT_SWEEP_SECONDS_PER_SHEET,
  HIGHLIGHT_SWEEP_SECONDS_PER_SHEET_BEFORE,
} from '../constants/highlight-model-call.constants';

/**
 * Clips that get their own research: every selected clip. A job never has more clips than its plan's
 * `maxClips` (the settings check refuses it), so no separate cap exists.
 */
export function highlightClipResearchCount(clipCount: number): number {
  return Math.max(0, Math.floor(clipCount));
}

/** Correction calls for one clip's first try: its lines in batches. A clip with speech has at least one. */
export function highlightCaptionCorrectionBatches(clipMs: number): number {
  const lines = Math.ceil(
    Math.max(0, clipMs) / HIGHLIGHT_PLATFORM_MS_PER_SECOND / HIGHLIGHT_CAPTION_LINE_SECONDS,
  );
  return Math.max(1, Math.ceil(lines / HIGHLIGHT_CAPTION_CORRECTION_CALL_LINES));
}

/** Speech calls to hear one clip again: its length over the average piece. */
export function highlightClipRehearCalls(clipMs: number): number {
  return Math.max(
    1,
    Math.ceil(
      Math.max(0, clipMs) / HIGHLIGHT_PLATFORM_MS_PER_SECOND / HIGHLIGHT_REHEAR_PIECE_SECONDS,
    ),
  );
}

/** The OBSERVE requests the doubled sweep added: the new sheets less the old ones, 8 to a request. */
export function highlightExtraSweepRequests(sourceMs: number): number {
  const seconds = Math.ceil(Math.max(0, sourceMs) / HIGHLIGHT_PLATFORM_MS_PER_SECOND);
  const added =
    Math.ceil(seconds / HIGHLIGHT_SWEEP_SECONDS_PER_SHEET) -
    Math.ceil(seconds / HIGHLIGHT_SWEEP_SECONDS_PER_SHEET_BEFORE);
  return Math.ceil(Math.max(0, added) / HIGHLIGHT_OBSERVE_CALL_SHEETS);
}

/**
 * The share of an OBSERVE request the doubled sweep added, as a fraction of the sheets: the sheets now
 * less the sheets before, over the sheets now. OBSERVE's analysis was always paid by the plan's fee, so
 * only this share of a request's real cost goes to the user's wallet (ADR-303). Zero for a source with
 * no length or one that did not gain a sheet.
 */
export function highlightSweepShare(sourceMs: number): { numerator: bigint; denominator: bigint } {
  const seconds = Math.ceil(Math.max(0, sourceMs) / HIGHLIGHT_PLATFORM_MS_PER_SECOND);
  const now = Math.ceil(seconds / HIGHLIGHT_SWEEP_SECONDS_PER_SHEET);
  const before = Math.ceil(seconds / HIGHLIGHT_SWEEP_SECONDS_PER_SHEET_BEFORE);
  return now <= 0
    ? { numerator: 0n, denominator: 1n }
    : { numerator: BigInt(Math.max(0, now - before)), denominator: BigInt(now) };
}
