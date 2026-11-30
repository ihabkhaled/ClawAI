import { ForbiddenException, ServiceUnavailableException } from '@nestjs/common';
import {
  FeatureAccessErrorCode,
  featureDenialErrorCode,
  type FeatureDenialReason,
} from '@claw/shared-types';

/**
 * Access could not be checked, because the account service did not answer. Always a 503: never a
 * 403, and never a reason to fall back to a default plan.
 */
export class FeatureAccessUnavailableException extends ServiceUnavailableException {
  constructor() {
    super({
      message: FeatureAccessErrorCode.FEATURE_ACCESS_UNAVAILABLE,
      errorCode: FeatureAccessErrorCode.FEATURE_ACCESS_UNAVAILABLE,
    });
  }
}

/** A refused request for new work, with the contract's stable code and the reason. */
export function featureAccessDenied(reason: FeatureDenialReason): ForbiddenException {
  const errorCode = featureDenialErrorCode(reason);
  return new ForbiddenException({ message: errorCode, errorCode, reason });
}
