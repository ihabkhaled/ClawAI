/** Express's own default, and right for every route not listed below (TD-032). */
export const JSON_BODY_LIMIT = '100kb';

/**
 * An admin saving a curated catalog entry: up to 64 tools, each with an input schema of 16 KiB and a
 * description of 1,024 characters (about 1.2 MB). Every other body here is small; tool arguments are
 * capped at 32 KiB.
 */
export const CURATED_ENTRY_BODY_ROUTE = /^\/api\/v1\/plugins\/admin\/curated(?:$|\/[^/]*\/?$)/i;
export const CURATED_ENTRY_BODY_LIMIT = '2mb';

export const USER_AUTHORIZATION_PREFIX = 'Bearer ';
