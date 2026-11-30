import { HttpStatus } from '@nestjs/common';
import { RoutingRefusalCode } from '@claw/shared-types';

import { BusinessException } from '../../../common/errors';
import {
  PRIVACY_FIRST_REFUSED_MESSAGE,
  PRIVACY_FIRST_REFUSED_MESSAGE_KEY,
} from '../constants/local-only.constants';

/** Privacy-first never uses a cloud model: with no local one the turn is refused under its own code. */
export function privacyFirstRefusal(): BusinessException {
  return new BusinessException(
    PRIVACY_FIRST_REFUSED_MESSAGE,
    RoutingRefusalCode.PRIVACY_FIRST_NO_LOCAL_MODEL,
    HttpStatus.CONFLICT,
    PRIVACY_FIRST_REFUSED_MESSAGE_KEY,
  );
}

/** Throws when routing refused this turn for that reason (`routingRefusalCode` on message.routed). */
export function assertNotPrivacyRefused(routingRefusalCode: string | undefined): void {
  if (routingRefusalCode === String(RoutingRefusalCode.PRIVACY_FIRST_NO_LOCAL_MODEL)) {
    throw privacyFirstRefusal();
  }
}
