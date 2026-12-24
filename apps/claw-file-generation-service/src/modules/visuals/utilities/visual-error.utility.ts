import type { FileErrorCode } from '@claw/shared-types';

import type { VisualCheck } from '../enums/visual.enum';
import type { VisualFailure } from '../types/visual.types';

/** An expected failure with a stable code. It never carries the user's words. */
export class VisualError extends Error implements VisualFailure {
  constructor(
    readonly code: FileErrorCode,
    readonly check: VisualCheck,
    readonly params: Record<string, string | number> = {},
  ) {
    super(`${code}:${check}`);
  }
}
