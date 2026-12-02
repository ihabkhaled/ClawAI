import { HIGHLIGHT_DEFAULT_MAX_UPLOAD_BYTES } from '../constants/highlight-policy.constants';
import type { HighlightUploadPolicyFacts } from '../types/highlight-upload.types';

/**
 * The largest video file an upload may be (ADR-254): the policy's `maxUploadBytes` (4 GiB when the
 * version names none), never above `maxSourceBytes`, which the worker enforces again.
 */
export function highlightUploadMaxBytes(config: HighlightUploadPolicyFacts): number {
  return Math.min(
    config.maxUploadBytes ?? HIGHLIGHT_DEFAULT_MAX_UPLOAD_BYTES,
    config.maxSourceBytes,
  );
}
