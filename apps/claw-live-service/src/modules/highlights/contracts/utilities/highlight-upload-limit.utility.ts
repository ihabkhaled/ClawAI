import {
  HIGHLIGHT_CLAMD_MAX_STREAM_BYTES,
  HIGHLIGHT_DEFAULT_FREE_UPLOAD_SHARE_PERCENT,
  HIGHLIGHT_DEFAULT_MAX_OPEN_UPLOAD_BYTES_PER_USER,
  HIGHLIGHT_DEFAULT_MAX_UPLOAD_BYTES,
} from '../constants/highlight-policy.constants';
import type {
  HighlightFreeUploadPolicyFacts,
  HighlightOpenUploadPolicyFacts,
  HighlightUploadPolicyFacts,
} from '../types/highlight-upload.types';

/** The bytes one user's open and queued uploads may reserve together (4 GiB when none is named). */
export function highlightOpenUploadMaxBytes(config: HighlightOpenUploadPolicyFacts): number {
  return config.maxOpenUploadBytesPerUser ?? HIGHLIGHT_DEFAULT_MAX_OPEN_UPLOAD_BYTES_PER_USER;
}

/**
 * The largest video file an upload may be (ADR-254): the policy's `maxUploadBytes` (4 GiB when the
 * version names none), never above `maxSourceBytes` (which the worker enforces again) and never above the
 * largest file ClamAV can scan, 2 GiB - 1 (ADR-259): a file that cannot be scanned is not accepted.
 */
export function highlightUploadMaxBytes(config: HighlightUploadPolicyFacts): number {
  return Math.min(
    config.maxUploadBytes ?? HIGHLIGHT_DEFAULT_MAX_UPLOAD_BYTES,
    config.maxSourceBytes,
    HIGHLIGHT_CLAMD_MAX_STREAM_BYTES,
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
