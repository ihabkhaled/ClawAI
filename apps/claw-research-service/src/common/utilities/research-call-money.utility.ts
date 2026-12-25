import { HttpStatus } from '@nestjs/common';
import { PaygCreditExhaustedError } from '@claw/shared-entitlements';
import { BillingErrorCode } from '@claw/shared-types';

import { ResearchErrorCode } from '../enums/research-error-code.enum';
import { BusinessException } from '../errors/business.exception';
import type { ReservedResearchFeature } from '../types/research-usage.types';

/** The ledger model name of a call whose vendor has a price. */
export function modelOfCall(feature: ReservedResearchFeature): string {
  return feature === 'WEB_SEARCH' ? 'web-search' : 'page-read';
}

/** auth's money answers keep their code (the web already has the words); no answer is a 503. */
export function moneyRefusalOf(error: unknown): unknown {
  if (!(error instanceof PaygCreditExhaustedError)) return error;
  if (error.errorCode === BillingErrorCode.PAYG_PRICING_UNAVAILABLE) {
    return new BusinessException(
      'errors.permissions.unavailable',
      ResearchErrorCode.ENTITLEMENTS_UNAVAILABLE,
      HttpStatus.SERVICE_UNAVAILABLE,
    );
  }
  return new BusinessException(error.errorCode, error.errorCode, HttpStatus.PAYMENT_REQUIRED);
}
