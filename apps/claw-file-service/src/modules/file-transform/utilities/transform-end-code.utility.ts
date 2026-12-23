import { FileErrorCode } from '@claw/shared-types';

/**
 * The code a transform that made no file gives back with its slot (ADR-319). A security refusal here is read as the
 * user's own source file (an upload may hold a virus, and the output of a conversion carries it), so it is said apart
 * and the model tokens of the try stay charged; every other code is what the worker or the engine said.
 */
export function transformEndCode(code: FileErrorCode): string {
  return code === FileErrorCode.SCAN_REFUSED ? 'SOURCE_SCAN_REFUSED' : code;
}
