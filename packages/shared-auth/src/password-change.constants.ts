/** The one code every service answers while the account still has to change its password (ADR-265). */
export const PASSWORD_CHANGE_REQUIRED_CODE = 'PASSWORD_CHANGE_REQUIRED';
export const PASSWORD_CHANGE_REQUIRED_MESSAGE =
  'You must change your password before you can continue.';

/** Route metadata set by `@AllowDuringPasswordChange()`. */
export const PASSWORD_CHANGE_ALLOWED_KEY = 'claw:allowDuringPasswordChange';

/**
 * Set per user while a change is pending, for credentials that carry no claim (agent devices,
 * session keys, runners). auth-service refreshes it; the TTL is what retires a stale one.
 */
export const PASSWORD_CHANGE_REQUIRED_KEY_PREFIX = 'auth:password-change:required:';
export const PASSWORD_CHANGE_REQUIRED_TTL_SECONDS = 300;
export const PASSWORD_CHANGE_MARKER_REFRESH_MS = 60_000;

/** Set per session once it changed its password, so the token it already holds works at once. */
export const PASSWORD_CHANGE_SATISFIED_KEY_PREFIX = 'auth:password-change:satisfied:';

export const BEARER_PREFIX = 'Bearer';
