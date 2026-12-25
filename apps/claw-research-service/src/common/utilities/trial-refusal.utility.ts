import { EntitlementsRequestError } from '@claw/shared-entitlements';

import { TRIAL_REFUSAL_MESSAGES } from '../constants/research-usage.constants';
import { BusinessException } from '../errors/business.exception';

/**
 * The refusal chat shows for an ended or used-up trial, passed through with auth's own code and
 * status; null for every other failure.
 */
export function trialRefusal(error: unknown): BusinessException | null {
  if (!(error instanceof EntitlementsRequestError)) return null;
  const message = TRIAL_REFUSAL_MESSAGES.get(error.errorCode);
  return message === undefined
    ? null
    : new BusinessException(message, error.errorCode, error.status);
}
