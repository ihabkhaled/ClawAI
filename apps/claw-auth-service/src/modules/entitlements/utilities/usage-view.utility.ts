import { PLAN_GATE_BY_FEATURE } from '../constants/usage-view.constants';
import {
  type FeatureAllowanceView,
  type UsagePlanLimits,
  type UsageWindowView,
} from '../types/usage-view.types';

/**
 * The allowance row a plan switch agrees with. Chat, memory and the other services gate on the plan's `allow*`
 * switches and never on the feature rule, so a rule that says otherwise would show the user a feature the server
 * refuses, or cross out one it serves.
 */
export function withPlanGate(
  row: FeatureAllowanceView,
  plan: UsagePlanLimits | null,
): FeatureAllowanceView {
  const gate = PLAN_GATE_BY_FEATURE.get(row.feature);
  if (plan === null || gate === undefined) {
    return row;
  }
  if (!gate(plan)) {
    return { ...row, allowed: false, limit: null, used: 0, remaining: null, window: null };
  }
  // A denied row with no limit is a disabled rule; one with a limit is a used-up allowance and stays as it is.
  return !row.allowed && row.limit === null ? { ...row, allowed: true } : row;
}

/**
 * Turns a raw Redis counter into a usage window.
 *
 * A missing key means zero, not an error: a user who has not spent anything
 * this period simply has no counter yet, and that is the most common case on a
 * freshly rolled-over day.
 *
 * `limit: null` (unlimited) yields `remaining: null` rather than a number —
 * inventing a remaining figure for an unlimited window would make the UI draw
 * a bar that can only ever be wrong.
 */
export function readWindowCounter(
  raw: string | null,
  limit: number | null,
  periodKey: string,
): UsageWindowView {
  const parsed = raw === null ? Number.NaN : Number.parseInt(raw, 10);
  // A corrupt counter reads as zero rather than NaN. NaN would propagate
  // through every arithmetic below and render as "NaN of 1,000".
  const used = Number.isFinite(parsed) && parsed > 0 ? parsed : 0;

  return {
    used,
    limit,
    remaining: limit === null ? null : Math.max(0, limit - used),
    periodKey,
  };
}
