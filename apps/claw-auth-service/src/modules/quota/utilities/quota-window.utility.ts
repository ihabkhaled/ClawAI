import { QuotaWindow } from '@claw/shared-types';
import { isoWeekKey, utcMonthKey } from '../../../common/utilities/period-key.utility';
import { utcDateString } from '../constants/quota.constants';
import { type QuotaWindowLimits } from '../types/quota.types';

// The UTC period a window's counter is bucketed by.
export function periodKeyForWindow(window: QuotaWindow, now: Date): string {
  if (window === QuotaWindow.WEEK) {
    return isoWeekKey(now);
  }
  if (window === QuotaWindow.MONTH) {
    return utcMonthKey(now);
  }
  return utcDateString(now);
}

// null = unlimited for this window, 0 = disabled. Not interchangeable.
export function limitForWindow(window: QuotaWindow, limits: QuotaWindowLimits): number | null {
  if (window === QuotaWindow.WEEK) {
    return limits.weekly;
  }
  if (window === QuotaWindow.MONTH) {
    return limits.monthly;
  }
  return limits.daily;
}

/** A plan's token limits, or null for no plan and a plan that limits no tokens. */
export function planTokenLimits(
  plan: {
    dailyTokenQuota: number | null;
    weeklyTokenQuota: number | null;
    monthlyTokenQuota: number | null;
  } | null,
): { daily: number; weekly: number | null; monthly: number | null } | null {
  if (plan === null) {
    return null;
  }
  const daily = plan.dailyTokenQuota ?? 0;
  const weekly = plan.weeklyTokenQuota ?? null;
  const monthly = plan.monthlyTokenQuota ?? null;
  return [daily, weekly, monthly].some((limit) => (limit ?? 0) > 0)
    ? { daily, weekly, monthly }
    : null;
}

/** Does a call of this size no longer fit what a switched-on window has left? */
export function isTokenWindowShort(
  windows: readonly { limit: number | null; used: number }[],
  needed: number,
): boolean {
  return windows.some(({ limit, used }) => limit !== null && limit > 0 && limit - used < needed);
}
