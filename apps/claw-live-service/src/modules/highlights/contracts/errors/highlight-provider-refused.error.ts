import { HighlightErrorCode } from '@claw/shared-types';

import { HighlightError } from './highlight.error';

/** No allowed model can be asked: each provider refused the platform's key or is out of credit. */
export class HighlightProviderRefusedError extends HighlightError {
  constructor() {
    super(HighlightErrorCode.HIGHLIGHT_MODEL_UNAVAILABLE);
    this.name = 'HighlightProviderRefusedError';
  }
}
