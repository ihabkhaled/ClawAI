/** The user id a platform-wide sealed value is bound to. A real user id is a UUID, so it can never collide. */
export const OAUTH_APP_SEAL_USER = 'platform';
export const OAUTH_APP_SEAL_PREFIX = 'oauth-app:';

export const OAUTH_APP_NAME_PATTERN = /^[a-z0-9][a-z0-9-]{0,38}[a-z0-9]$/;
// invariant(security): input bounds on an admin form body, so one request cannot carry an unbounded list or secret.
export const OAUTH_APP_SECRET_MAX = 1024;
// invariant(security): bounds how many platforms one app form may list.
export const OAUTH_APP_SLUGS_MAX = 24;
// invariant(security): bounds how many extra authorize parameters one app may carry.
export const OAUTH_APP_PARAMS_MAX = 10;
export const OAUTH_APP_PARAM_KEY_PATTERN = /^[a-z][a-z0-9_]{0,39}$/;
export const OAUTH_APP_PARAM_VALUE_PATTERN = /^[!-~]{1,200}$/;
export const OAUTH_APP_SEPARATOR_PATTERN = /^[ ,]$/;
// invariant(security): a page of the admin list stays bounded.
export const OAUTH_APP_LIST_MAX = 200;

/** Authorize parameters an admin may never set: the sign-in itself owns each of them. */
export const OAUTH_APP_RESERVED_PARAMS: ReadonlySet<string> = new Set([
  'response_type',
  'client_id',
  'client_secret',
  'redirect_uri',
  'state',
  'code',
  'code_verifier',
  'code_challenge',
  'code_challenge_method',
  'scope',
  'resource',
  'grant_type',
  'refresh_token',
  'token',
]);

export const OAUTH_APP_CACHE_CONTROL = 'private, no-store';
