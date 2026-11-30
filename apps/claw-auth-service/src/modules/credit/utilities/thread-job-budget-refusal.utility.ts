import { ForbiddenException } from '@nestjs/common';
import {
  type FeatureAccessDecision,
  featureDenialErrorCode,
  type FeatureDenialReason,
  ProductFeature,
} from '@claw/shared-types';

import { PlanFeatureKey, PlanFeatureWindow } from '../../../generated/prisma';
import { type FeatureReservationRefusal } from '../../quota/types/quota.types';
import {
  FEATURE_ACCESS_REFUSAL_MESSAGES,
  THREAD_ALLOWANCE_OFF_TEXT,
  THREAD_ALLOWANCE_UNAVAILABLE_CODE,
  THREAD_LIFETIME_ALLOWANCE_RENEWAL_TEXT,
  THREAD_MONTHLY_ALLOWANCE_OFF_TEXT,
  THREAD_MONTHLY_ALLOWANCE_RENEWAL_TEXT,
} from '../constants/thread-job-budget.constants';

/**
 * The 403 for new Thread work the account may not start at all (ADR-242). FEATURE_NOT_PERMITTED is
 * the role; FEATURE_NOT_IN_PLAN carries `featureState`, so the interface offers an upgrade only
 * when it is LOCKED.
 */
export function threadAccessRefusal(
  decision: FeatureAccessDecision,
  reason: FeatureDenialReason,
): ForbiddenException {
  const code = featureDenialErrorCode(reason);
  return new ForbiddenException({
    statusCode: 403,
    code,
    message: FEATURE_ACCESS_REFUSAL_MESSAGES.get(code) ?? code,
    feature: ProductFeature.THREAD_GENERATION,
    featureState: decision.state,
    reason,
  });
}

function exhaustedMessage(decision: FeatureReservationRefusal): string {
  const lifetime = decision.window === PlanFeatureWindow.LIFETIME;
  const scope = lifetime ? 'for the life of the account' : 'a month';
  const renewal = lifetime
    ? THREAD_LIFETIME_ALLOWANCE_RENEWAL_TEXT
    : THREAD_MONTHLY_ALLOWANCE_RENEWAL_TEXT;
  const plural = decision.limit === 1 ? '' : 's';
  const verb = decision.used === 1 ? 'is' : 'are';
  return `Your plan allows ${String(decision.limit)} Thread generation${plural} ${scope}, and ${String(decision.used)} ${verb} used or held by a generation that is still running. ${renewal}`;
}

function allowanceMessage(decision: FeatureReservationRefusal): string {
  if (decision.reason !== 'FEATURE_DISABLED') return exhaustedMessage(decision);
  return decision.window === PlanFeatureWindow.LIFETIME
    ? THREAD_ALLOWANCE_OFF_TEXT
    : THREAD_MONTHLY_ALLOWANCE_OFF_TEXT;
}

/**
 * The 403 for a Thread the plan's allowance does not cover: none included, or the month's or the
 * lifetime number used up OR held by a generation still running. It names used and limit and says
 * when it frees up (the owner could not tell the two apart before).
 */
export function threadAllowanceRefusal(decision: FeatureReservationRefusal): ForbiddenException {
  return new ForbiddenException({
    statusCode: 403,
    code: THREAD_ALLOWANCE_UNAVAILABLE_CODE,
    message: allowanceMessage(decision),
    feature: PlanFeatureKey.THREAD_GENERATION,
    reason: decision.reason,
    used: decision.used,
    limit: decision.limit,
    window: decision.window,
  });
}
