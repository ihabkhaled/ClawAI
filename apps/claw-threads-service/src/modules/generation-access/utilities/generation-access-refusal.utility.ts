import { ForbiddenException, HttpStatus, ServiceUnavailableException } from '@nestjs/common';
import {
  FeatureAccessErrorCode,
  type FeatureAccessState,
  featureDenialErrorCode,
  type FeatureDenialReason,
  ProductFeature,
} from '@claw/shared-types';

import { codedErrorBody } from '../../../common/utilities/coded-error-body.utility';
import {
  THREAD_GENERATION_ACCESS_UNAVAILABLE_MESSAGE,
  THREAD_GENERATION_REFUSAL_MESSAGES,
} from '../constants/generation-access.constants';

/**
 * The 403 for a caller who may not create. `featureState` tells the interface whether to offer an
 * upgrade (LOCKED) or to show nothing (HIDDEN). The fields are the ones auth-service sends when its
 * Thread budget refuses the same thing, so a client reads one shape.
 */
export function generationDeniedError(
  reason: FeatureDenialReason,
  featureState: FeatureAccessState,
): ForbiddenException {
  return new ForbiddenException(
    codedErrorBody(
      THREAD_GENERATION_REFUSAL_MESSAGES.get(reason) ?? '',
      featureDenialErrorCode(reason),
      HttpStatus.FORBIDDEN,
      { feature: ProductFeature.THREAD_GENERATION, reason, featureState },
    ),
  );
}

/** The 503 for "access could not be checked": never a 403, and never an assumed plan. */
export function generationAccessUnavailableError(): ServiceUnavailableException {
  return new ServiceUnavailableException(
    codedErrorBody(
      THREAD_GENERATION_ACCESS_UNAVAILABLE_MESSAGE,
      FeatureAccessErrorCode.FEATURE_ACCESS_UNAVAILABLE,
      HttpStatus.SERVICE_UNAVAILABLE,
      { feature: ProductFeature.THREAD_GENERATION },
    ),
  );
}
