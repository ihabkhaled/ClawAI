import {
  HIGHLIGHT_DEFAULT_FREE_UPLOAD_SHARE_PERCENT,
  HIGHLIGHT_DEFAULT_MAX_OPEN_UPLOAD_BYTES_PER_USER,
  HIGHLIGHT_DEFAULT_MAX_UPLOAD_BYTES,
} from '../constants/highlight-policy.constants';
import { HIGHLIGHT_UPLOAD_HARD_MAX_BYTES } from '../constants/highlight-scan-window.constants';
import type {
  HighlightFreeUploadPolicyFacts,
  HighlightOpenUploadPolicyFacts,
  HighlightUploadPolicyFacts,
} from '../types/highlight-upload.types';

/**
 * The bytes one user's open and queued uploads may reserve together. When none is named: 4 GiB, or
 * one largest file when that is bigger, so a raised upload size is usable on its own.
 */
export function highlightOpenUploadMaxBytes(
  config: HighlightUploadPolicyFacts & HighlightOpenUploadPolicyFacts,
): number {
  return (
    config.maxOpenUploadBytesPerUser ??
    Math.max(HIGHLIGHT_DEFAULT_MAX_OPEN_UPLOAD_BYTES_PER_USER, highlightUploadMaxBytes(config))
  );
}

/**
 * The largest video file an upload may be (ADR-254): the policy's `maxUploadBytes` (4 GiB when the
 * version names none), never above `maxSourceBytes` (which the worker enforces again) and never above 20 GiB.
 * A file over clamd's own limit is scanned in overlapping windows (ADR-272), never skipped.
 */
export function highlightUploadMaxBytes(config: HighlightUploadPolicyFacts): number {
  return Math.min(
    config.maxUploadBytes ?? HIGHLIGHT_DEFAULT_MAX_UPLOAD_BYTES,
    config.maxSourceBytes,
    HIGHLIGHT_UPLOAD_HARD_MAX_BYTES,
  );
}

/**
 * The same for a Free account: one largest file unless the policy names a number, and never more than
 * the cap every user has.
 */
export function highlightFreeOpenUploadMaxBytes(
  config: HighlightUploadPolicyFacts &
    HighlightOpenUploadPolicyFacts &
    HighlightFreeUploadPolicyFacts,
): number {
  return Math.min(
    config.freeMaxOpenUploadBytesPerUser ?? highlightUploadMaxBytes(config),
    highlightOpenUploadMaxBytes(config),
  );
}

/**
 * The bytes all open uploads together may reach before a Free create is refused: its share of the disk
 * budget, never below one largest file, so an empty volume takes any upload a plan allows.
 */
export function highlightFreeUploadPoolMaxBytes(
  config: HighlightUploadPolicyFacts & HighlightFreeUploadPolicyFacts & { diskBudgetBytes: number },
): number {
  const percent = config.freeUploadSharePercent ?? HIGHLIGHT_DEFAULT_FREE_UPLOAD_SHARE_PERCENT;
  return Math.max(
    Math.floor((config.diskBudgetBytes * percent) / 100),
    highlightUploadMaxBytes(config),
  );
}
