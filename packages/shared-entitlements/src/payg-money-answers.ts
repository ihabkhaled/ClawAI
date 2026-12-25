import { BillingErrorCode } from '@claw/shared-types';

import type { PaygMayStartResult, PaygPlatformCostResult } from './payg-meter.types';
import { PAYG_MONTH_EDGE_GRACE_MS } from './payg-money.constants';

/** One answer of auth-service as it arrived; `null` in its place means nothing arrived. */
export type PaygAnswer = { status: number; payload: unknown };

/** Vendor tool fees on the wire: rounded up, only when positive, never beside a fixed price. */
export function toolCostWire(
  toolCostMicroUsd: number | undefined,
  fixedCostMicroUsd: number | undefined,
): { toolCostMicroUsd?: number } {
  const cost = Math.ceil(toolCostMicroUsd ?? 0);
  return fixedCostMicroUsd === undefined && Number.isSafeInteger(cost) && cost > 0
    ? { toolCostMicroUsd: cost }
    : {};
}

function readString(payload: unknown, key: string): string | null {
  if (typeof payload !== 'object' || payload === null) {
    return null;
  }
  const value: unknown = Reflect.get(payload, key);
  return typeof value === 'string' ? value : null;
}

function hasCode(payload: unknown, code: string): boolean {
  return readString(payload, 'errorCode') === code || readString(payload, 'code') === code;
}

function isSuccess(status: number): boolean {
  return status >= 200 && status < 300;
}

/** A clock ahead of auth-service by a moment: the cost belongs to a month auth has not started yet. */
function isAtMonthEdge(occurredAt: Date, now: Date): boolean {
  const monthStart = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1);
  return (
    occurredAt.getTime() >= monthStart && now.getTime() - monthStart < PAYG_MONTH_EDGE_GRACE_MS
  );
}

/** The `platform-cost` table of the wire contract. Anything it does not name keeps the cost. */
export function readPlatformCostAnswer(
  answer: PaygAnswer | null,
  occurredAt: Date,
  now: Date = new Date(),
): PaygPlatformCostResult {
  if (answer === null) {
    return { status: 'KEEP', httpStatus: null };
  }
  const { status, payload } = answer;
  const keep: PaygPlatformCostResult = { status: 'KEEP', httpStatus: status };
  if (isSuccess(status)) {
    const recorded: unknown =
      typeof payload === 'object' && payload !== null ? Reflect.get(payload, 'recorded') : null;
    if (typeof recorded !== 'boolean') {
      return keep;
    }
    return { status: recorded ? 'RECORDED' : 'ALREADY_RECORDED' };
  }
  if (status === 409) {
    return { status: 'REFUSED', code: 'PLATFORM_COST_CONFLICT' };
  }
  if (status === 400) {
    if (!hasCode(payload, 'PLATFORM_COST_OUT_OF_PERIOD')) {
      return { status: 'REFUSED', code: 'VALIDATION_FAILED' };
    }
    return isAtMonthEdge(occurredAt, now)
      ? keep
      : { status: 'REFUSED', code: 'PLATFORM_COST_OUT_OF_PERIOD' };
  }
  return status === 404 && hasCode(payload, 'ENTITY_NOT_FOUND')
    ? { status: 'REFUSED', code: 'ENTITY_NOT_FOUND' }
    : keep;
}

/** The `may-start` table of the wire contract. Only its 204 lets the work start. */
export function readMayStartAnswer(answer: PaygAnswer | null): PaygMayStartResult {
  const tryAgain: PaygMayStartResult = {
    allowed: false,
    reason: 'TRY_AGAIN',
    code: BillingErrorCode.PAYG_PRICING_UNAVAILABLE,
  };
  if (answer === null) {
    return tryAgain;
  }
  const { status, payload } = answer;
  if (status === 204) {
    return { allowed: true };
  }
  if (status === 402) {
    const code = readString(payload, 'errorCode') ?? readString(payload, 'code');
    return {
      allowed: false,
      reason: 'LIMIT_REACHED',
      code: (code as BillingErrorCode | null) ?? BillingErrorCode.PROVIDER_COST_BUDGET_EXCEEDED,
    };
  }
  if (status === 400) {
    return { ...tryAgain, reason: 'INVALID_REQUEST' };
  }
  if (status === 404 && hasCode(payload, 'ENTITY_NOT_FOUND')) {
    return { ...tryAgain, reason: 'UNKNOWN_USER' };
  }
  return tryAgain;
}
