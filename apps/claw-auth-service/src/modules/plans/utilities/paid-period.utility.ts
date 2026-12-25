import { PRORATION_RATIO_SCALE } from '@claw/shared-constants';
import { calculateRemainingRatioScaled, multiplyByScaledRatio } from '@claw/shared-utilities';

import {
  type AllowanceStep,
  type PaidPeriod,
  type RefundedPeriod,
} from '../types/paid-period.types';

/** `months` calendar months after `from`, in UTC, on the same day or the last day a shorter month has. */
export function addUtcMonths(from: Date, months: number): Date {
  const result = new Date(from.getTime());
  result.setUTCDate(1);
  result.setUTCMonth(result.getUTCMonth() + months);
  const lastDay = new Date(
    Date.UTC(result.getUTCFullYear(), result.getUTCMonth() + 1, 0),
  ).getUTCDate();
  result.setUTCDate(Math.min(from.getUTCDate(), lastDay));
  return result;
}

/** How many whole monthly steps from `anchor` fit up to `until`. */
export function wholeMonthsBetween(anchor: Date, until: Date): number {
  let months = 0;
  while (addUtcMonths(anchor, months + 1) <= until) {
    months += 1;
  }
  return months;
}

/**
 * The paid month `now` is in. Every step is counted from the anchor (31 January, 28 February, 31 March), and
 * no month starts at or after the end of the paid time: the grace days stay in the last paid month.
 */
export function paidPeriodAt(anchor: Date, through: Date, now: Date): PaidPeriod {
  let step = 0;
  let next = addUtcMonths(anchor, 1);
  while (next <= now && next < through) {
    step += 1;
    next = addUtcMonths(anchor, step + 1);
  }
  const start = addUtcMonths(anchor, step);
  return { start, end: through > start && through < next ? through : next };
}

/**
 * From when use counts against the month that starts at `periodStart`. A refunded month that had not run out
 * by then is still the same month of use, so paying again after a refund never gives the credit twice.
 */
export function carriedFrom(periodStart: Date, refunded: readonly RefundedPeriod[]): Date {
  return [...refunded]
    .sort((a, b) => b.refundedAt.getTime() - a.refundedAt.getTime())
    .reduce(
      (from, period) => (period.end > from && period.start < from ? period.start : from),
      periodStart,
    );
}

/**
 * THE upgrade rule (REQ-PLAN-CREDIT-003; a default the owner has not confirmed yet). The plan in force when the
 * paid month starts gives its full credit. A larger plan inside the month adds the difference to the plan before
 * it, times the share of the month still left, on the same time basis as payment's proration. A smaller plan
 * lowers the allowance at once. Computed from the whole history each time, so a repeated event, a reconciliation
 * or a second replica adds nothing, and downgrading then upgrading again never gives more than the first time.
 * `steps` are oldest first.
 */
export function paidMonthAllowance(steps: readonly AllowanceStep[], month: PaidPeriod): bigint {
  let level = 0n;
  let previous: bigint | null = null;
  for (const { at, allowance } of steps) {
    if (previous === null || at <= month.start) {
      level = allowance;
    } else if (allowance > previous) {
      const left = calculateRemainingRatioScaled(+month.start, +month.end, +at);
      level += BigInt(
        multiplyByScaledRatio(Number(allowance - previous), left, PRORATION_RATIO_SCALE),
      );
    } else if (allowance < level) {
      level = allowance;
    }
    previous = allowance;
  }
  return level;
}
