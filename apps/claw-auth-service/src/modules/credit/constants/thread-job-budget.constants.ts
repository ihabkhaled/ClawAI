import { FeatureAccessErrorCode } from '@claw/shared-types';

/** The code a caller can match on when the budget is only momentarily busy (HTTP 503). */
export const THREAD_BUDGET_BUSY_CODE = 'THREAD_BUDGET_BUSY';

/**
 * The code of the 403 that says the plan's Thread allowance is none, used up or held. The body also
 * carries `feature`, `used`, `limit` and `window` so a caller can say how much is used and when it
 * frees up.
 */
export const THREAD_ALLOWANCE_UNAVAILABLE_CODE = 'THREAD_ALLOWANCE_UNAVAILABLE';

export const THREAD_MONTHLY_ALLOWANCE_OFF_TEXT = 'Your plan allows no Thread generations a month.';

export const THREAD_ALLOWANCE_OFF_TEXT = 'Your plan allows no Thread generations.';

/** When each cap frees up again, in plain words: a month renews, the lifetime number never does. */
export const THREAD_MONTHLY_ALLOWANCE_RENEWAL_TEXT =
  'It renews on the first day of the next month (UTC), and frees up sooner if the running generation ends or fails on our side.';

export const THREAD_LIFETIME_ALLOWANCE_RENEWAL_TEXT =
  'It frees up only if the running generation ends or fails on our side.';

export const FEATURE_ACCESS_REFUSAL_MESSAGES: ReadonlyMap<FeatureAccessErrorCode, string> = new Map(
  [
    [FeatureAccessErrorCode.FEATURE_NOT_PERMITTED, 'Your role does not allow Thread generation.'],
    [FeatureAccessErrorCode.FEATURE_NOT_IN_PLAN, 'Your plan does not include Thread generation.'],
    [FeatureAccessErrorCode.FEATURE_PLATFORM_CLOSED, 'Thread generation is switched off.'],
  ],
);

/**
 * The rolling window platform-failure refunds are counted in. The cap itself is the admin setting
 * `auth.threadFreeRefundsPerDay` (ADR-296).
 */
// invariant(security): the denominator of the refund cap. Shortening it lets deliberately failing jobs earn more refunds than the cap
// allows (cap 20 over one minute is about 28,800 a day), so only the cap is tunable (money panel, ADR-299).
export const THREAD_FREE_REFUND_WINDOW_MS = 24 * 60 * 60 * 1000;
