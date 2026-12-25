import { ForbiddenException } from '@nestjs/common';
import { type EntitlementsAdapter, EntitlementsRequestError } from '@claw/shared-entitlements';

import { FeatureAccessUnavailableException } from '../errors/feature-access.exceptions';

/**
 * The check chat uses: auth-service refuses an account whose trial is over or was never granted
 * (administrators pass). For NEW work only; what runs or is saved is never asked.
 */
export async function assertTrialLive(
  entitlements: EntitlementsAdapter,
  userId: string,
): Promise<void> {
  try {
    await entitlements.getEntitlements(userId);
  } catch (error: unknown) {
    if (!(error instanceof EntitlementsRequestError)) throw new FeatureAccessUnavailableException();
    throw new ForbiddenException({ message: error.errorCode, errorCode: error.errorCode });
  }
}
