// The unit outcomes of the media stages, and how SCAN splits a source into buckets.

import { HighlightErrorCode, HighlightStage } from '@claw/shared-types';

import { HIGHLIGHT_SIGNAL_BUCKET_SECONDS } from '../../contracts/constants/highlight-engine.constants';
import { HighlightUnitOutcomeKind } from '../../contracts/enums/highlight-unit-outcome-kind.enum';
import { HighlightError } from '../../contracts/errors/highlight.error';
import type {
  UnitFailOutcome,
  UnitOutcome,
  UnitSpec,
} from '../../contracts/types/highlight-stage.types';
import {
  HIGHLIGHT_SCAN_MIN_TAIL_MS,
  HIGHLIGHT_SCAN_UNIT_KEY_PREFIX,
} from '../constants/highlight-scan.constants';
import { isTransientHighlightMediaError } from './highlight-ytdlp-error.utility';

/** A transient code is retried; every other code is a fact about the source and fails the unit. */
export function highlightMediaFailure(code: HighlightErrorCode): UnitOutcome {
  return isTransientHighlightMediaError(code)
    ? { kind: HighlightUnitOutcomeKind.RETRY, errorCode: code }
    : { kind: HighlightUnitOutcomeKind.FAIL, errorCode: code };
}

/** The outcome of a thrown HighlightError; anything else goes on to the engine. */
export function highlightMediaOutcome(error: unknown): UnitOutcome {
  if (error instanceof HighlightError) return highlightMediaFailure(error.code);
  throw error;
}

/** The source file is gone or broken: ACQUIRE runs again, once. */
export function highlightMissingSource(): UnitFailOutcome {
  return {
    kind: HighlightUnitOutcomeKind.FAIL,
    errorCode: HighlightErrorCode.HIGHLIGHT_ASSET_MISSING,
    rewindTo: HighlightStage.ACQUIRE,
  };
}

export function highlightScanBucketCount(durationMs: number): number {
  const bucketMs = HIGHLIGHT_SIGNAL_BUCKET_SECONDS * 1000;
  return Math.max(1, Math.ceil((durationMs - HIGHLIGHT_SCAN_MIN_TAIL_MS) / bucketMs));
}

export function highlightScanUnits(durationMs: number): UnitSpec[] {
  return Array.from({ length: highlightScanBucketCount(durationMs) }, (_unused, bucket) => ({
    unitKey: `${HIGHLIGHT_SCAN_UNIT_KEY_PREFIX}${String(bucket)}`,
    phase: 0,
    input: { bucket },
  }));
}

/**
 * The source range of a bucket, clipped to the measured length. The last bucket takes a short tail.
 * Null when the file ends before the bucket starts.
 */
export function highlightScanRange(
  bucket: number,
  plannedMs: number,
  measuredMs: number,
): { startMs: number; endMs: number } | null {
  const bucketMs = HIGHLIGHT_SIGNAL_BUCKET_SECONDS * 1000;
  const startMs = bucket * bucketMs;
  const last = bucket >= highlightScanBucketCount(plannedMs) - 1;
  const endMs = Math.min(measuredMs, last ? measuredMs : startMs + bucketMs);
  return endMs - startMs < HIGHLIGHT_SCAN_MIN_TAIL_MS ? null : { startMs, endMs };
}
