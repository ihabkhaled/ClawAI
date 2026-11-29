import { HighlightErrorCode } from '@claw/shared-types';

import { HighlightError } from '../../contracts/errors/highlight.error';

/**
 * The credit meter could not answer. Nothing was held or charged and the work did not run: a
 * temporary failure the unit retries, never a pause that asks the user to buy credit.
 */
export class HighlightMeterUnavailableError extends HighlightError {
  constructor() {
    super(HighlightErrorCode.HIGHLIGHT_BILLING_UNAVAILABLE);
    this.name = 'HighlightMeterUnavailableError';
  }
}
