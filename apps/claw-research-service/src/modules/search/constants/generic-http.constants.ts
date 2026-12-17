// The shape limits of a GENERIC_HTTP provider's `publicConfig.mapping`. Every limit here is a
// property of the wire or of the safety check, never a business number: the numbers an admin tunes
// (results per call, most pages, the count cap) are fields of the row's mapping.

/** invariant(wire): the one mapping version this adapter understands. */
export const GENERIC_MAPPING_VERSION = 1;

/** invariant(safety): a property name that would reach the prototype chain is never a field path or a parameter name. */
export const GENERIC_FORBIDDEN_NAMES: ReadonlySet<string> = new Set([
  '__proto__',
  'prototype',
  'constructor',
]);

/** invariant(wire): a request path under the base URL: no query, no fragment, no dot segments, no backslash. */
export const GENERIC_PATH_PATTERN = /^\/[A-Za-z0-9\-._~/%]*$/u;
/** invariant(safety): an encoded dot, slash or backslash in a path: the URL parser decodes them into dot segments or a new authority. */
export const GENERIC_ENCODED_PATH_PATTERN = /%(?:2e|2f|5c)/iu;
/** invariant(wire): one segment of a dotted property path (`results.organic`, `data.0.title`). */
export const GENERIC_PATH_SEGMENT_PATTERN = /^[A-Za-z0-9_-]{1,64}$/u;
/** invariant(wire): a query or body parameter name. */
export const GENERIC_PARAM_NAME_PATTERN = /^[A-Za-z_][A-Za-z0-9_.\-[\]]{0,63}$/u;
/** invariant(wire): an HTTP header name (RFC 9110 token, letters, digits and hyphen only). */
export const GENERIC_HEADER_NAME_PATTERN = /^[A-Za-z0-9-]{1,64}$/u;
/** invariant(wire): an auth scheme word such as `Bearer`. */
export const GENERIC_AUTH_SCHEME_PATTERN = /^[A-Za-z][A-Za-z0-9-]{0,31}$/u;
/** invariant(wire): a freshness or other filter value passed on to the provider. */
export const GENERIC_FILTER_VALUE_PATTERN = /^[A-Za-z0-9_-]{1,32}$/u;

/** invariant(safety): headers a mapping may never name: they would redirect, smuggle or carry a login. */
export const GENERIC_FORBIDDEN_HEADERS: ReadonlySet<string> = new Set([
  'host',
  'content-length',
  'content-type',
  'transfer-encoding',
  'connection',
  'cookie',
  'set-cookie',
  'upgrade',
  'proxy-authorization',
]);

/** invariant(wire): the longest request path, dotted field path and fixed value a mapping may hold. */
export const GENERIC_PATH_MAX_CHARS = 200;
export const GENERIC_FIELD_PATH_MAX_CHARS = 200;
// invariant(security): bounds the walk through an untrusted reply; no real result list is nested deeper
export const GENERIC_FIELD_PATH_MAX_DEPTH = 8;
// invariant(security): bounds the stored mapping an admin can save; a vendor call has a handful of fixed values
export const GENERIC_FIXED_MAX_ENTRIES = 20;
export const GENERIC_FIXED_VALUE_MAX_CHARS = 200;
/** invariant(wire): the largest result list or page count a mapping may ask for in one call. */
export const GENERIC_PER_PAGE_MAX = 100;
// invariant(security): hard ceiling of the per-provider setting, so one typo cannot multiply paid calls
export const GENERIC_MAX_PAGES_MAX = 10;
// invariant(security): sanity bound of a stored page or offset number, not a limit anybody tunes
export const GENERIC_FIRST_PAGE_MAX = 1_000;
export const GENERIC_STATUS_LIST_MAX = 20;

/** invariant(wire): the longest text kept from one reply field. A reply is hostile text that reaches a model later. */
export const GENERIC_TITLE_MAX_CHARS = 300;
export const GENERIC_SNIPPET_MAX_CHARS = 1_500;
export const GENERIC_DATE_MAX_CHARS = 64;
export const GENERIC_URL_MAX_CHARS = 2_048;

/** The status codes meant when a mapping does not list its own. */
export const GENERIC_DEFAULT_OUT_OF_CREDIT: readonly number[] = [402];
export const GENERIC_DEFAULT_RATE_LIMITED: readonly number[] = [429];
export const GENERIC_DEFAULT_RETRYABLE: readonly number[] = [502, 503, 504];
/** The status a retryable reply is reported as, so the breaker treats it as an unavailable provider. */
export const GENERIC_RETRYABLE_REPORTED_STATUS = 503;

/** How the adapter names itself in the fixed sentences it throws. */
export const GENERIC_PROVIDER_NAME = 'Custom provider';

/** The health probe's search words when the mapping gives none. */
export const GENERIC_HEALTH_DEFAULT_QUERY = 'ping';

/**
 * A value that looks like a credential. Matched on save, so a key pasted into the mapping or the public
 * config is refused with a message that sends the admin to the key field.
 * invariant(safety): these are shapes of real credentials, not limits.
 */
export const GENERIC_SECRET_VALUE_PATTERNS: readonly RegExp[] = [
  /\bsk-[A-Za-z0-9_-]{16,}/u,
  /\bgh[pousr]_[A-Za-z0-9]{20,}/u,
  /\bAKIA[0-9A-Z]{12,}/u,
  /\bapify_api_[A-Za-z0-9]{10,}/u,
  /\bxox[abprs]-[A-Za-z0-9-]{10,}/u,
  /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\./u,
  /\bBearer\s+[A-Za-z0-9._~+/=-]{12,}/iu,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/u,
  /^(?=[A-Za-z0-9_-]*\d)(?=[A-Za-z0-9_-]*[A-Za-z])[A-Za-z0-9_-]{32,}$/u,
];

/** invariant(safety): a property whose name, lower-cased with its hyphens and underscores removed, is one of these holds a credential; its value belongs in the key field. */
export const GENERIC_SECRET_KEY_NAMES: ReadonlySet<string> = new Set([
  'apikey',
  'xapikey',
  'accesstoken',
  'authtoken',
  'token',
  'secret',
  'clientsecret',
  'password',
  'passwd',
  'pwd',
  'authorization',
  'bearer',
]);

// invariant(security): how deep the secret scan walks a config before it gives up and refuses
export const GENERIC_SECRET_SCAN_MAX_DEPTH = 10;
