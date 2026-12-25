import {
  EntitlementGrantType,
  type Prisma,
  type UserPlanAssignment,
} from '../../../generated/prisma';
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
  prisma: Prisma.TransactionClient,
  input: ApplyEntitlementInput,
  planPriceVersionId: string | null,
): Promise<PaidAssignmentFields> {
  const earlier = input.subscriptionId
    ? await prisma.userPlanAssignment.findMany({
        where: { userId: input.userId, sourceSubscriptionId: input.subscriptionId },
        orderBy: { startsAt: 'desc' },
      })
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
  prisma: Prisma.TransactionClient,
  input: ApplyEntitlementInput,
  planPriceVersionId: string | null,
): Promise<number> {
  const version =
    planPriceVersionId !== null && planPriceVersionId === input.planPriceVersionId
      ? await prisma.planPriceVersion.findUnique({ where: { id: planPriceVersionId } })
      : null;
  const whole = wholeMonthsBetween(
    new Date(input.effectiveAtMs),
    new Date(input.entitlementValidUntilMs),
  );
  return version ? BILLING_INTERVAL_MONTHS[version.billingInterval] : Math.max(1, whole);
}

/** Marks the returned subscription, so buying again in the same month cannot give its credit twice. */
export async function markPaymentReturned(
  prisma: Prisma.TransactionClient,
  input: ApplyEntitlementInput,
  current: UserPlanAssignment | null,
): Promise<void> {
  const subscriptionId = input.subscriptionId ?? current?.sourceSubscriptionId ?? null;
  if (subscriptionId === null) {
    return;
  }
  await prisma.userPlanAssignment.updateMany({
    where: {
      userId: input.userId,
      sourceSubscriptionId: subscriptionId,
      grantType: EntitlementGrantType.PAID_SUBSCRIPTION,
      paidRefundedAt: null,
    },
    data: { paidRefundedAt: new Date(input.effectiveAtMs) },
  });
}
