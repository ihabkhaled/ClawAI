import { ForbiddenException } from '@nestjs/common';
import { type EntitlementsAdapter, findTrialRefusal } from '@claw/shared-entitlements';

import { FeatureAccessUnavailableException } from '../errors/feature-access.exceptions';

/**
 * The check chat uses: auth-service refuses an account whose trial is over or was never granted
 * (administrators pass). For NEW work only; what runs or is saved is never asked.
 */
export async function assertTrialLive(
  entitlements: EntitlementsAdapter,
  userId: string,
): Promise<void> {
  const refusal = await findTrialRefusal(entitlements, userId).catch(() => {
    throw new FeatureAccessUnavailableException();
  });
  if (refusal !== null) {
    throw new ForbiddenException({ message: refusal.errorCode, errorCode: refusal.errorCode });
  }
}
