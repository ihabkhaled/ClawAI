import {
  HIGHLIGHT_CLAMD_MAX_STREAM_BYTES,
  HIGHLIGHT_DEFAULT_MAX_UPLOAD_BYTES,
} from '../constants/highlight-policy.constants';
import type { HighlightUploadPolicyFacts } from '../types/highlight-upload.types';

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
