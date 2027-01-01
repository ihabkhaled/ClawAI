import { EventPattern } from '@claw/shared-types';

import { EntitlementGrantType, type UserPlanAssignment } from '../../../generated/prisma';
import { type PrismaSession } from '../../../generated/prisma/client';
import {
  ENTITLEMENT_REVOKING_PATTERNS,
  GIVEN_GRANT_TYPES,
  RETURNED_PAYMENT_PATTERNS,
  REVOKED_GRANT_REASON_PREFIX,
} from '../constants/entitlement-inbox.constants';
import { BILLING_INTERVAL_MONTHS } from '../../plans/constants/plan-interval-pricing.constants';
import { type PaidAssignmentFields } from '../../plans/types/paid-period.types';
import { addUtcMonths, wholeMonthsBetween } from '../../plans/utilities/paid-period.utility';
import { type ApplyEntitlementInput, type PaidPeriodWire } from '../types/entitlement-inbox.types';

/** The producer's paid period, when it sends one. */
export function toPaidPeriodMs(
  event: PaidPeriodWire,
): Pick<ApplyEntitlementInput, 'paidPeriodStartMs' | 'paidPeriodEndMs'> {
  return {
    ...(event.paidPeriodStart
      ? { paidPeriodStartMs: new Date(event.paidPeriodStart).getTime() }
      : {}),
    ...(event.paidPeriodEnd ? { paidPeriodEndMs: new Date(event.paidPeriodEnd).getTime() } : {}),
  };
}

/**
 * The paid months of the assignment a billing event writes. One subscription is one payment: its first
 * assignment sets the anchor and every later event of it (plan change, reconciliation, redelivery) keeps it,
 * so no event can start the month again. A subscription first seen without an anchor was bought before paid
 * months existed and stays on the calendar month.
 */
export async function findPaidFields(
  prisma: PrismaSession,
  input: ApplyEntitlementInput,
  planPriceVersionId: string | null,
): Promise<PaidAssignmentFields> {
  const earlier = input.subscriptionId
    ? await prisma.orm.public.UserPlanAssignment.where({
        userId: input.userId,
        sourceSubscriptionId: input.subscriptionId,
      })
        .orderBy((assignment) => assignment.startsAt.desc())
        .all()
    : [];
  const months = await monthsPaid(prisma, input, planPriceVersionId);
  if (earlier.length > 0) {
    return extendPaidFields(earlier, input, months);
  }
  const anchor = new Date(input.paidPeriodStartMs ?? input.effectiveAtMs);
  const paidEnd = input.paidPeriodEndMs ?? addUtcMonths(anchor, months).getTime();
  return {
    paidPeriodAnchorAt: anchor,
    paidThroughAt: new Date(Math.min(paidEnd, input.entitlementValidUntilMs)),
  };
}

/** The same anchor; the paid time grows only when the subscription was paid for again. */
function extendPaidFields(
  earlier: readonly UserPlanAssignment[],
  input: ApplyEntitlementInput,
  months: number,
): PaidAssignmentFields {
  const known = earlier.find((row) => row.paidPeriodAnchorAt);
  const anchor = known?.paidPeriodAnchorAt ?? null;
  if (anchor === null) {
    return { paidPeriodAnchorAt: null, paidThroughAt: null };
  }
  const through = known?.paidThroughAt ?? addUtcMonths(anchor, 1);
  const next = addUtcMonths(anchor, wholeMonthsBetween(anchor, through) + months);
  const paidAgain = next.getTime() <= input.entitlementValidUntilMs ? next : through;
  const paidEnd = input.paidPeriodEndMs ?? paidAgain.getTime();
  return { paidPeriodAnchorAt: anchor, paidThroughAt: new Date(Math.max(paidEnd, +through)) };
}

/** From the price version bought; without one, the whole months the entitlement lasts, at least one. */
async function monthsPaid(
  prisma: PrismaSession,
  input: ApplyEntitlementInput,
  planPriceVersionId: string | null,
): Promise<number> {
  const version =
    planPriceVersionId !== null && planPriceVersionId === input.planPriceVersionId
      ? await prisma.orm.public.PlanPriceVersion.where({ id: planPriceVersionId }).first()
      : null;
  const whole = wholeMonthsBetween(
    new Date(input.effectiveAtMs),
    new Date(input.entitlementValidUntilMs),
  );
  return version ? BILLING_INTERVAL_MONTHS[version.billingInterval] : Math.max(1, whole);
}

/** Did this very subscription buy the plan in force? Never for a granted plan or a missing record. */
export function isBoughtBy(
  current: Pick<UserPlanAssignment, 'grantType' | 'sourceSubscriptionId'> | null,
  subscriptionId: string | null,
): boolean {
  return (
    subscriptionId !== null &&
    current?.grantType === EntitlementGrantType.PAID_SUBSCRIPTION &&
    current.sourceSubscriptionId === subscriptionId
  );
}

/**
 * May a "nothing is paid" answer end the plan in force? Yes when the subscription it names bought that plan. It
 * may also name a newer row than the buying one (an unfinished or ended later purchase): then only a bought
 * plan whose own time has run out. A granted plan never.
 */
export function mayEndUnpaidPlan(
  current: Pick<
    UserPlanAssignment,
    'grantType' | 'sourceSubscriptionId' | 'entitlementValidUntil'
  > | null,
  input: Pick<ApplyEntitlementInput, 'subscriptionId' | 'effectiveAtMs'>,
): boolean {
  if (isBoughtBy(current, input.subscriptionId)) {
    return true;
  }
  const until = current?.entitlementValidUntil;
  return (
    input.subscriptionId !== null &&
    current?.grantType === EntitlementGrantType.PAID_SUBSCRIPTION &&
    until !== null &&
    until !== undefined &&
    until.getTime() <= input.effectiveAtMs
  );
}

/**
 * Is the plan in force out of this revocation's reach? A given plan always is. A refund, chargeback or expiry
 * also leaves a bought plan that another subscription paid for; an expiry still ends one whose time has run out.
 */
export function isOutOfRevocationReach(
  current: Pick<
    UserPlanAssignment,
    'grantType' | 'sourceSubscriptionId' | 'entitlementValidUntil'
  > | null,
  input: Pick<ApplyEntitlementInput, 'pattern' | 'subscriptionId' | 'effectiveAtMs'>,
): boolean {
  if (current === null) {
    return false;
  }
  if (GIVEN_GRANT_TYPES.includes(current.grantType)) {
    return true;
  }
  if (
    current.grantType !== EntitlementGrantType.PAID_SUBSCRIPTION ||
    !current.sourceSubscriptionId
  ) {
    return false;
  }
  if (input.pattern === EventPattern.BILLING_SUBSCRIPTION_EXPIRED) {
    return !mayEndUnpaidPlan(current, input);
  }
  return (
    RETURNED_PAYMENT_PATTERNS.includes(input.pattern) &&
    input.subscriptionId !== null &&
    !isBoughtBy(current, input.subscriptionId)
  );
}

/** Marks the returned subscription, so buying again in the same month cannot give its credit twice. */
export async function markPaymentReturned(
  prisma: PrismaSession,
  input: ApplyEntitlementInput,
  current: UserPlanAssignment | null,
): Promise<void> {
  const subscriptionId = input.subscriptionId ?? current?.sourceSubscriptionId ?? null;
  if (subscriptionId === null) {
    return;
  }
  await prisma.orm.public.UserPlanAssignment.where({
    userId: input.userId,
    sourceSubscriptionId: subscriptionId,
    grantType: EntitlementGrantType.PAID_SUBSCRIPTION,
    paidRefundedAt: null,
  }).updateAndCount({ paidRefundedAt: new Date(input.effectiveAtMs) });
}

/**
 * Out-of-order delivery: is the event older than the billing state in force? Retiring a plan writes a new
 * assignment with no billing event, so its start says nothing: the state it carried over is compared, and a
 * refund or a plan change made before the move still applies. An old grant of the retired plan never does.
 */
export async function isOlderThanApplied(
  prisma: PrismaSession,
  current: Pick<UserPlanAssignment, 'id' | 'startsAt'>,
  input: Pick<ApplyEntitlementInput, 'effectiveAtMs' | 'planId' | 'pattern'>,
): Promise<boolean> {
  let state = current;
  while (state.startsAt.getTime() > input.effectiveAtMs) {
    const move = await prisma.orm.public.PlanRetirementMigration.where({
      replacementAssignmentId: state.id,
    }).first();
    const restoresRetired =
      !ENTITLEMENT_REVOKING_PATTERNS.includes(input.pattern) && input.planId === move?.sourcePlanId;
    const carried =
      move && !restoresRetired
        ? await prisma.orm.public.UserPlanAssignment.where({ id: move.sourceAssignmentId }).first()
        : null;
    if (carried === null) {
      return true;
    }
    state = carried;
  }
  return false;
}

/**
 * A paid event that lost to a newer assignment although its time still runs: the newer one is not a payment and
 * not a revocation (an administrator's assignment or downgrade, or a trial), so the customer is not on what
 * they paid for.
 */
export function isUnappliedPayment(
  current: Pick<UserPlanAssignment, 'grantType' | 'grantReason'>,
  input: Pick<ApplyEntitlementInput, 'entitlementValidUntilMs'>,
): boolean {
  return (
    current.grantType !== EntitlementGrantType.PAID_SUBSCRIPTION &&
    !(current.grantReason ?? '').startsWith(REVOKED_GRANT_REASON_PREFIX) &&
    input.entitlementValidUntilMs > Date.now()
  );
}
