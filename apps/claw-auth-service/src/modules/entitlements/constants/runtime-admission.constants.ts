import { BillingErrorCode, QuotaWindow } from '@claw/shared-types';

/** What a client sends for provider or model when the platform should route the run. */
export const RUNTIME_ADMISSION_AUTO_ROUTE_SENTINEL = 'AUTO';

/**
 * Sent by a chat-service that publishes an AUTO run's plan (allowed models,
 * access mode, cost classes) to routing. Without it an AUTO run is judged like
 * a named model, as before: an older chat-service published AUTO with no plan,
 * and admitting it then would let routing pick outside the plan.
 *
 * A header, not a body field: the body schema is strict, so an older
 * auth-service would reject an unknown field but ignores an unknown header.
 */
export const RUNTIME_ADMISSION_PLAN_ROUTING_HEADER = 'x-claw-runtime-plan-routing';
export const RUNTIME_ADMISSION_PLAN_ROUTING_HEADER_ON = '1';

/** The code of a used-up window: the same one the web chat send answers with. */
export const RUNTIME_ADMISSION_QUOTA_CODE: ReadonlyMap<QuotaWindow, BillingErrorCode> = new Map([
  [QuotaWindow.DAY, BillingErrorCode.QUOTA_DAILY_EXCEEDED],
  [QuotaWindow.WEEK, BillingErrorCode.QUOTA_WEEKLY_EXCEEDED],
  [QuotaWindow.MONTH, BillingErrorCode.QUOTA_MONTHLY_EXCEEDED],
  [QuotaWindow.BILLING_PERIOD, BillingErrorCode.QUOTA_MONTHLY_EXCEEDED],
]);

export const RUNTIME_ADMISSION_QUOTA_MESSAGE: ReadonlyMap<string, string> = new Map([
  [BillingErrorCode.QUOTA_DAILY_EXCEEDED, 'Daily token quota exceeded'],
  [BillingErrorCode.QUOTA_WEEKLY_EXCEEDED, 'Weekly token quota exceeded'],
  [BillingErrorCode.QUOTA_MONTHLY_EXCEEDED, 'Monthly token quota exceeded'],
  // Names the limit and gives no figure: the plan's ceiling is a margin number.
  [BillingErrorCode.PROVIDER_COST_BUDGET_EXCEEDED, 'Monthly usage limit of your plan reached'],
]);

/**
 * The idempotency record of one run start. It reads and writes no quota
 * counter: admission used to add its estimate to the day key web chat uses and
 * never settled it, so every run cost extra allowance. Real tokens are counted
 * once, by chat-service, when each model call settles.
 *
 * ARGV: fingerprint, refusal code ('' means none), ttl seconds, acknowledgement.
 * The replay is answered first: a start that was already admitted keeps its
 * answer even after its own run used the allowance up.
 */
export const RUNTIME_ADMISSION_RESERVE_LUA = `
local fingerprint = redis.call('HGET', KEYS[1], 'fingerprint')
if fingerprint then
  if fingerprint ~= ARGV[1] then return {'CONFLICT', 'RUNTIME_ADMISSION_CONFLICT'} end
  return {'REPLAY', redis.call('HGET', KEYS[1], 'ack')}
end
if ARGV[2] ~= '' then return {'DENIED', ARGV[2]} end
redis.call('HSET', KEYS[1], 'fingerprint', ARGV[1], 'ack', ARGV[4])
redis.call('EXPIRE', KEYS[1], tonumber(ARGV[3]))
return {'OK', ARGV[4]}
`;
