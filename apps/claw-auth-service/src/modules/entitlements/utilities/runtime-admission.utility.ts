import { createHash, randomUUID } from 'node:crypto';
import { ALL_MODELS_HIDDEN_KEY } from '@claw/shared-constants';
import { BillingErrorCode, QuotaWindow } from '@claw/shared-types';

import { PlanModelAccessMode } from '../../../generated/prisma';
import { secondsUntilEndOfUtcDay } from '../../quota/constants/quota.constants';
import {
  RUNTIME_ADMISSION_AUTO_ROUTE_SENTINEL,
  RUNTIME_ADMISSION_QUOTA_CODE,
} from '../constants/runtime-admission.constants';
import type { RuntimeAdmissionDto } from '../dto/runtime-admission.dto';
import type { UserEntitlements } from '../types/entitlements.types';
import type { RuntimeAdmissionAck } from '../types/runtime-admission.types';

function sha256(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

export function runtimeAdmissionKey(userId: string, requestId: string): string {
  return `runtime-admission:{${sha256(userId)}}:${sha256(requestId)}`;
}

export function runtimeAdmissionFingerprint(input: RuntimeAdmissionDto): string {
  return sha256(
    JSON.stringify({
      estimatedTokens: input.estimatedTokens,
      model: input.model,
      provider: input.provider,
      requestId: input.requestId,
      userId: input.userId,
    }),
  );
}

export function runtimeAdmissionAck(
  input: RuntimeAdmissionDto,
  planId: string | null,
  adminBypass: boolean,
): RuntimeAdmissionAck {
  return {
    requestId: input.requestId,
    planId,
    estimatedTokens: input.estimatedTokens,
    reservationId: randomUUID(),
    replayed: false,
    adminBypass,
  };
}

export function runtimeAdmissionTtl(now: Date): number {
  return secondsUntilEndOfUtcDay(now);
}

/** True when either half asks the platform to route. */
export function isAutoRuntimeRoute(provider: string, model: string): boolean {
  return [provider, model].some(
    (value) => value.trim().toUpperCase() === RUNTIME_ADMISSION_AUTO_ROUTE_SENTINEL,
  );
}

/**
 * The window that is used up, or null.
 *
 * The same selection chat-service's web gate makes (rules/46): every limited
 * window counts and the one with the least left wins, so both sides name the
 * same window. `limit: null` is unlimited, `0` is disabled, and a snapshot with
 * no window list falls back to the day figures, never to "no limits".
 */
export function usedUpQuotaWindow(quota: UserEntitlements['quota']): QuotaWindow | null {
  if (quota.unlimited || quota.adminBypass) return null;
  const limited = (quota.windows ?? []).flatMap((entry) =>
    entry.limit === null ? [] : [{ window: entry.window, left: entry.limit - entry.used }],
  );
  const candidates =
    limited.length > 0
      ? limited
      : [{ window: QuotaWindow.DAY, left: quota.dailyLimit - quota.used }];
  const tightest = candidates.reduce((tight, next) => (next.left < tight.left ? next : tight));
  return tightest.left <= 0 ? tightest.window : null;
}

/**
 * The code a run start is refused with, or '' to admit it. The month's provider cost (REQ-QUOTA-001) is named first,
 * as the web chat names it: its wait is a month, so naming a shorter token window would send the user back to fail
 * again. Then a used-up token window, with its own code. An administrator has neither limit.
 */
export function runtimeAdmissionRefusal(quota: UserEntitlements['quota']): string {
  if (quota.providerCostReached === true && !quota.unlimited && !quota.adminBypass) {
    return BillingErrorCode.PROVIDER_COST_BUDGET_EXCEEDED;
  }
  // Bought credit pays past the token windows; each model call of the run is then charged to it.
  const usedUp = quota.boughtCreditContinues === true ? null : usedUpQuotaWindow(quota);
  return usedUp === null ? '' : (RUNTIME_ADMISSION_QUOTA_CODE.get(usedUp) ?? '');
}

/** Whether the plan gives routing anything at all to choose from. */
export function planGrantsAnAutoRoute(entitlement: UserEntitlements): boolean {
  if (entitlement.isAdmin) return true;
  if (entitlement.hiddenModels?.includes(ALL_MODELS_HIDDEN_KEY)) return false;
  switch (entitlement.modelAccessMode) {
    case PlanModelAccessMode.ALLOW_ALL:
    case PlanModelAccessMode.LEGACY_UNRESTRICTED:
      return true;
    case PlanModelAccessMode.ALLOW_COST_CLASSES:
      return (entitlement.allowedCostClasses ?? []).length > 0;
    case PlanModelAccessMode.ALLOW_LIST:
      return entitlement.allowedModels.some((entry) => entry.isAllowed && entry.allowAsPrimary);
    default:
      return false;
  }
}
