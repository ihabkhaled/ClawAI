import { AuthRateLimitPolicy } from '../enums/auth-rate-limit-policy.enum';
import { AuthRateLimitScope } from '../enums/auth-rate-limit-scope.enum';
import { AuthRateLimitSuccessAction } from '../enums/auth-rate-limit-success-action.enum';
import type { AuthRateLimitRule } from '../types/auth-rate-limit.types';

/** Redis key prefix. Every part after it is a policy, a scope and a SHA-256 digest. */
export const AUTH_RATE_LIMIT_KEY_PREFIX = 'auth:rl:';

/** Reflector metadata key set by `@AuthRateLimit(policy)`. */
export const AUTH_RATE_LIMIT_METADATA_KEY = 'claw:auth-rate-limit-policy';

/**
 * How long one Redis hit may take before the limiter gives up and lets the
 * request through. The client is built with `maxRetriesPerRequest: null`, so
 * during an outage a command would otherwise wait forever and take sign-in
 * down with it.
 */
export const AUTH_RATE_LIMIT_REDIS_TIMEOUT_MS = 250;

/** Code of the 503 returned when the limiter cannot count (rules/58 item 7, ADR-230). */
export const AUTH_RATE_LIMIT_UNAVAILABLE_ERROR_CODE = 'AUTH_RATE_LIMITER_UNAVAILABLE';

/** For a log reader only; the frontend renders its own translated copy. */
export const AUTH_RATE_LIMIT_UNAVAILABLE_ERROR_MESSAGE =
  'Sign-in is temporarily unavailable. Please try again shortly.';

/** Seconds a client is told to wait after the 503 above. */
export const AUTH_RATE_LIMIT_UNAVAILABLE_RETRY_AFTER_SECONDS = 30;

/** The code the frontend already maps for a 429 (ApiErrorCode.RATE_LIMITED). */
export const AUTH_RATE_LIMIT_ERROR_CODE = 'RATE_LIMITED';

/** For a log reader only; the frontend renders its own translated copy (rule 43 §2). */
export const AUTH_RATE_LIMIT_ERROR_MESSAGE = 'Too many attempts. Please try again later.';

export const RETRY_AFTER_HEADER = 'Retry-After';

/** Bucket for a request with no usable address at all. */
export const UNKNOWN_CLIENT_IP = 'unknown';

const MINUTE = 60;
const FIFTEEN_MINUTES = 15 * MINUTE;
const HOUR = 60 * MINUTE;

/**
 * The approved budgets (owner decision 2026-10-02, rules/58).
 *
 * - Login: 10 / 15 min per IP+address stops guessing one account; 30 / 15 min
 *   per IP stops spraying many. 30 is high enough that a person who locked a
 *   throwaway address can still sign in to their real one from the same IP.
 *   A SUCCESSFUL sign-in resets its IP+address window and refunds its own
 *   per-IP hit, so only failures use the budget: an SDK that signs in on
 *   every run, or an office behind one NAT, is never refused for signing in
 *   correctly (rules/58 item 10).
 * - Register: the one route that reveals a taken address (ADR-096), so the
 *   tightest: 5 / hour per IP, 3 / hour per address.
 * - Token confirms (reset, verification, email change): 10 / 15 min per IP
 *   bounds token guessing; the tokens are long, so this is belt and braces.
 * - Reset request and verification resend keep their per-address cooldown in
 *   EmailDispatchCooldownService; this adds 5 / hour per IP on top.
 * - Refresh: 60 / min per IP. Every open tab refreshes, so this is loose.
 *   Not keyed per token family: that needs a database read before the limit.
 * - Web session (ADR-279): the web app keeps its access token in memory, so
 *   every page load spends one refresh. 120 / min per IP; sign-out 30 / min.
 * - VS Code: init 10 / min, exchange 20 / min per IP.
 * - Bot check (anti-abuse, 2026-11-27): config 60 / 15 min and challenge
 *   30 / 15 min per IP. A form asks for one challenge per submit; a solver
 *   farming challenges from one address is what this stops.
 */
export const AUTH_RATE_LIMIT_POLICIES: ReadonlyMap<
  AuthRateLimitPolicy,
  readonly AuthRateLimitRule[]
> = new Map<AuthRateLimitPolicy, readonly AuthRateLimitRule[]>([
  [
    AuthRateLimitPolicy.LOGIN,
    [
      {
        scope: AuthRateLimitScope.IP_EMAIL,
        limit: 10,
        windowSeconds: FIFTEEN_MINUTES,
        onSuccess: AuthRateLimitSuccessAction.RESET,
      },
      {
        scope: AuthRateLimitScope.IP,
        limit: 30,
        windowSeconds: FIFTEEN_MINUTES,
        onSuccess: AuthRateLimitSuccessAction.REFUND,
      },
    ],
  ],
  [
    AuthRateLimitPolicy.REGISTER,
    [
      { scope: AuthRateLimitScope.IP, limit: 5, windowSeconds: HOUR },
      { scope: AuthRateLimitScope.EMAIL, limit: 3, windowSeconds: HOUR },
    ],
  ],
  [
    AuthRateLimitPolicy.REFRESH,
    [{ scope: AuthRateLimitScope.IP, limit: 60, windowSeconds: MINUTE }],
  ],
  [
    AuthRateLimitPolicy.WEB_SESSION_REFRESH,
    [{ scope: AuthRateLimitScope.IP, limit: 120, windowSeconds: MINUTE }],
  ],
  [
    AuthRateLimitPolicy.WEB_SESSION_LOGOUT,
    [{ scope: AuthRateLimitScope.IP, limit: 30, windowSeconds: MINUTE }],
  ],
  [
    AuthRateLimitPolicy.PASSWORD_RESET_REQUEST,
    [{ scope: AuthRateLimitScope.IP, limit: 5, windowSeconds: HOUR }],
  ],
  [
    AuthRateLimitPolicy.PASSWORD_RESET_CONFIRM,
    [{ scope: AuthRateLimitScope.IP, limit: 10, windowSeconds: FIFTEEN_MINUTES }],
  ],
  [
    AuthRateLimitPolicy.EMAIL_VERIFICATION_RESEND,
    [{ scope: AuthRateLimitScope.IP, limit: 5, windowSeconds: HOUR }],
  ],
  [
    AuthRateLimitPolicy.EMAIL_VERIFICATION_CONFIRM,
    [{ scope: AuthRateLimitScope.IP, limit: 10, windowSeconds: FIFTEEN_MINUTES }],
  ],
  [
    AuthRateLimitPolicy.EMAIL_CHANGE_CONFIRM,
    [{ scope: AuthRateLimitScope.IP, limit: 10, windowSeconds: FIFTEEN_MINUTES }],
  ],
  [
    AuthRateLimitPolicy.VSCODE_AUTHORIZE_INIT,
    [{ scope: AuthRateLimitScope.IP, limit: 10, windowSeconds: MINUTE }],
  ],
  [
    AuthRateLimitPolicy.VSCODE_AUTHORIZE_EXCHANGE,
    [{ scope: AuthRateLimitScope.IP, limit: 20, windowSeconds: MINUTE }],
  ],
  [
    AuthRateLimitPolicy.BOT_CHECK_CONFIG,
    [{ scope: AuthRateLimitScope.IP, limit: 60, windowSeconds: FIFTEEN_MINUTES }],
  ],
  [
    AuthRateLimitPolicy.BOT_CHECK_CHALLENGE,
    [{ scope: AuthRateLimitScope.IP, limit: 30, windowSeconds: FIFTEEN_MINUTES }],
  ],
]);
