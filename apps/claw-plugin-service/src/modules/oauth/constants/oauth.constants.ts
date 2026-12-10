export const OAUTH_CALLBACK_PATH = '/api/v1/plugins/oauth/callback';
export const OAUTH_COOKIE_PATH = '/api/v1/plugins/oauth';
export const OAUTH_COOKIE_PREFIX = 'claw_plugin_oauth_';
export const OAUTH_COOKIE_NAME_HASH_LENGTH = 16;
/** SameSite=Lax: the cookie must come back with the provider's top-level redirect. */
export const OAUTH_COOKIE_OPTIONS = {
  httpOnly: true,
  secure: true,
  sameSite: 'lax',
  path: OAUTH_COOKIE_PATH,
} as const;

export const OAUTH_STATE_TTL_MS = 10 * 60_000;
/** 32 random bytes: 43 base64url characters, inside RFC 7636's 43..128 for a verifier. */
export const OAUTH_RANDOM_BYTES = 32;
export const OAUTH_QUERY_VALUE_MAX = 4096;
export const OAUTH_STATE_VALUE_MAX = 128;

export const OAUTH_TOKEN_TIMEOUT_MS = 10_000;
export const OAUTH_TOKEN_RESPONSE_MAX_BYTES = 65_536;
export const OAUTH_TOKEN_MAX_LENGTH = 8192;
export const OAUTH_EXPIRES_IN_MAX_SECONDS = 315_360_000;
export const OAUTH_INVALID_GRANT = 'invalid_grant';

/** Refresh a token this long before it runs out. */
export const OAUTH_REFRESH_SKEW_MS = 60_000;
export const OAUTH_REFRESH_LOCK_MS = 30_000;
export const OAUTH_REFRESH_WAIT_MS = 250;
export const OAUTH_REFRESH_WAIT_ATTEMPTS = 40;
/** The refresh token is sealed with its own additional data, so the two columns cannot be swapped. */
export const OAUTH_REFRESH_AAD_SUFFIX = ':refresh';
export const OAUTH_VERIFIER_AAD_PREFIX = 'oauth-state:';

export const OAUTH_CATALOG_PAGE = '/plugins';
export const OAUTH_SERVERS_PAGE = '/plugins/servers';
export const OAUTH_CACHE_CONTROL = 'no-store';
export const OAUTH_THROTTLE = { limit: 20, ttl: 60_000 } as const;

export const OAUTH_CLIENT_ID_PATTERN = /^[!-~]{1,256}$/;
export const OAUTH_SCOPE_PATTERN = /^[!-~]{1,200}$/;
export const OAUTH_SCOPES_MAX = 32;
export const OAUTH_TOKEN_PATTERN = /^[!-~]+$/;
