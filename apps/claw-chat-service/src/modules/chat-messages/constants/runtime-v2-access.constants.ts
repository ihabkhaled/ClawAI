import { BillingErrorCode } from '@claw/shared-types';
import { HttpStatus } from '@nestjs/common';

export const RUNTIME_V2_ADMISSION_TIMEOUT_MS = 8_000;
export const RUNTIME_V2_ADMISSION_PATH = '/api/v1/internal/runtime/admissions';

/**
 * Tells auth-service this build sends an AUTO run's plan to routing, which is
 * what lets auth admit AUTO on a restricted plan. A header, so an older
 * auth-service (strict body schema) ignores it instead of refusing the start.
 */
export const RUNTIME_V2_PLAN_ROUTING_HEADER = 'x-claw-runtime-plan-routing';
export const RUNTIME_V2_PLAN_ROUTING_HEADER_ON = '1';

/**
 * auth-service refusals a client must read exactly as the web sends them. Each
 * is passed through only with its own status.
 */
export const RUNTIME_V2_ADMISSION_PASSTHROUGH: ReadonlyMap<
  string,
  { status: HttpStatus; message: string }
> = new Map([
  [
    BillingErrorCode.QUOTA_DAILY_EXCEEDED,
    { status: HttpStatus.TOO_MANY_REQUESTS, message: 'Daily token quota exceeded' },
  ],
  [
    BillingErrorCode.QUOTA_WEEKLY_EXCEEDED,
    { status: HttpStatus.TOO_MANY_REQUESTS, message: 'Weekly token quota exceeded' },
  ],
  [
    BillingErrorCode.QUOTA_MONTHLY_EXCEEDED,
    { status: HttpStatus.TOO_MANY_REQUESTS, message: 'Monthly token quota exceeded' },
  ],
  // The plan's monthly usage limit; no figure, the ceiling is never shown.
  [
    BillingErrorCode.PROVIDER_COST_BUDGET_EXCEEDED,
    { status: HttpStatus.TOO_MANY_REQUESTS, message: 'Monthly usage limit of your plan reached' },
  ],
  ['PLAN_TRIAL_EXPIRED', { status: HttpStatus.FORBIDDEN, message: 'Plan trial expired' }],
]);
