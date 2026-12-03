import type { HighlightErrorCode } from '@claw/shared-types';

import type { HighlightUploadCheckOutcome } from '../types/highlight-upload-check.types';

/** The check ended: the file is refused for good with this code. */
export function highlightUploadRefused(code: HighlightErrorCode): HighlightUploadCheckOutcome {
  return { kind: 'REFUSED', code };
}
