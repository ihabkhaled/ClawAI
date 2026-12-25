import { type Prisma } from '../../../generated/prisma';

/** One paid month: `start` included, `end` the instant the next one begins or the paid time ends. */
export type PaidPeriod = { start: Date; end: Date };

/** The paid month that was running when its payment was returned. */
export type RefundedPeriod = PaidPeriod & { refundedAt: Date };

/** The paid month in force for one user. `countFrom` is earlier than `start` only after a refund. */
export type PaidWindow = PaidPeriod & { countFrom: Date };

/** What an assignment stores about the payment it came from; all null = the calendar month. */
export type PaidAssignmentFields = {
  paidPeriodAnchorAt: Date | null;
  paidThroughAt: Date | null;
};

export type AssignmentReader = Pick<Prisma.TransactionClient, 'userPlanAssignment'>;

/** The monthly credit a subscription's plan carries from `at` on. */
export type AllowanceStep = { at: Date; allowance: bigint };
