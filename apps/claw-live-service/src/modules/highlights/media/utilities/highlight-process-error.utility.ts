import { HighlightErrorCode } from '@claw/shared-types';

import type { BoundedProcessError } from '../../../../common/utilities/process.utility';
import { HighlightError } from '../../contracts/errors/highlight.error';

/**
 * A wrapper failure as a Highlight code. An abort stays what it is: the caller's signal asked for it
 * and the engine drops that unit.
 */
export function highlightProcessError(error: BoundedProcessError): Error {
  const codes = new Map<string, HighlightErrorCode>([
    ['PROCESS_TIMEOUT', HighlightErrorCode.HIGHLIGHT_SOURCE_TIMEOUT],
    ['PROCESS_STALLED', HighlightErrorCode.HIGHLIGHT_SOURCE_STALLED],
    ['PROCESS_SPAWN_FAILED', HighlightErrorCode.HIGHLIGHT_SOURCE_TOOL_UNAVAILABLE],
    ['PROCESS_OUTPUT_TOO_LARGE', HighlightErrorCode.HIGHLIGHT_SOURCE_UNREADABLE],
    ['PROCESS_CALLBACK_FAILED', HighlightErrorCode.HIGHLIGHT_SOURCE_FAILED],
  ]);
  const code = codes.get(error.code);
  return code === undefined ? error : new HighlightError(code);
}
