import { type HighlightErrorCode } from '@claw/shared-types';

/** A port failure with a stable code. The message is the code: never provider text or a URL. */
export class HighlightError extends Error {
  constructor(readonly code: HighlightErrorCode) {
    super(code);
    this.name = 'HighlightError';
  }
}
