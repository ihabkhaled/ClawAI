import type { Logger } from '@nestjs/common';
import type { EntitlementsAdapter } from '@claw/shared-entitlements';
import { HighlightErrorCode } from '@claw/shared-types';

import { HIGHLIGHT_ADMIN_PLAN_SLUG } from '../../contracts/constants/highlight-policy.constants';
import { HighlightError } from '../../contracts/errors/highlight.error';

/**
 * The caller's plan slug: the admin plan for an administrator without one, null for no plan. A
 * failed lookup refuses with HIGHLIGHT_POLICY_UNAVAILABLE: unknown is never an allowed plan.
 */
export async function highlightCallerPlanSlug(
  entitlements: EntitlementsAdapter,
  userId: string,
  logger: Pick<Logger, 'warn'>,
): Promise<string | null> {
  try {
    const found = await entitlements.getEntitlements(userId, { enforceTrial: false });
    return found.plan?.slug ?? (found.isAdmin ? HIGHLIGHT_ADMIN_PLAN_SLUG : null);
  } catch {
    logger.warn(`plan lookup failed for user ${userId}; refusing`);
    throw new HighlightError(HighlightErrorCode.HIGHLIGHT_POLICY_UNAVAILABLE);
  }
}
