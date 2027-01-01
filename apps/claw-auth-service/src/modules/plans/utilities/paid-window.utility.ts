import { or } from '@prisma/orm-postgres/orm-client';
import { EntitlementGrantType } from '../../../generated/prisma';
import {
  type AssignmentReader,
  type PaidWindow,
  type RefundedPeriod,
} from '../types/paid-period.types';
import { addUtcMonths, carriedFrom, paidPeriodAt } from './paid-period.utility';

/**
 * The paid month a user is in now; `null` = the calendar month (no payment: free, trial, admin grant,
 * migrated, or a subscription bought before paid months existed).
 */
export async function findPaidWindow(
  client: AssignmentReader,
  userId: string,
  now: Date,
): Promise<PaidWindow | null> {
  const current = await client.orm.public.UserPlanAssignment.where({ userId, status: 'ACTIVE' })
    .where((assignment) =>
      or(assignment.entitlementValidUntil.isNull(), assignment.entitlementValidUntil.gt(now)),
    )
    .orderBy((assignment) => assignment.startsAt.desc())
    .first();
  if (current?.grantType !== EntitlementGrantType.PAID_SUBSCRIPTION) {
    return null;
  }
  // An older release writes rows without the anchor (during a deploy, after a rollback): the subscription's
  // own earlier row still has it.
  const anchored =
    !current.paidPeriodAnchorAt && current.sourceSubscriptionId
      ? await client.orm.public.UserPlanAssignment.where({
          userId,
          sourceSubscriptionId: current.sourceSubscriptionId,
        })
          .where((assignment) => assignment.paidPeriodAnchorAt.isNotNull())
          .orderBy((assignment) => assignment.startsAt.desc())
          .first()
      : current;
  const anchor = anchored?.paidPeriodAnchorAt;
  if (!anchor) {
    return null;
  }
  const period = paidPeriodAt(anchor, anchored.paidThroughAt ?? addUtcMonths(anchor, 1), now);
  const refunded = await findRefundedPeriods(client, userId);
  return { ...period, countFrom: carriedFrom(period.start, refunded) };
}

/** The month of each returned payment; a subscription from before paid months had the calendar month. */
async function findRefundedPeriods(
  client: AssignmentReader,
  userId: string,
): Promise<RefundedPeriod[]> {
  const rows = await client.orm.public.UserPlanAssignment.where({ userId })
    .where((assignment) => assignment.paidRefundedAt.isNotNull())
    .all();
  return rows.flatMap((row) => {
    const refundedAt = row.paidRefundedAt;
    if (!refundedAt) {
      return [];
    }
    const anchor = row.paidPeriodAnchorAt;
    if (anchor) {
      const through = row.paidThroughAt ?? addUtcMonths(anchor, 1);
      return [{ ...paidPeriodAt(anchor, through, refundedAt), refundedAt }];
    }
    const start = new Date(Date.UTC(refundedAt.getUTCFullYear(), refundedAt.getUTCMonth(), 1));
    return [{ start, end: addUtcMonths(start, 1), refundedAt }];
  });
}
