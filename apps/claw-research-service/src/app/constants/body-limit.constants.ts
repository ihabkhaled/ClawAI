/** Express's own default, and right for every route not listed below (TD-032). */
export const JSON_BODY_LIMIT = '100kb';

/**
 * The two internal routes whose DTO can pass 100 kB: a research run (60 excluded URLs of 2,048
 * characters beside an 8,000 character intent) and a citation check (50 URLs of 2,048 with quotes of
 * 600). The user routes send neither list.
 */
export const INTERNAL_BODY_ROUTE =
  /^\/api\/v1\/internal\/research\/(?:runs|citations\/verify)\/?$/i;
export const INTERNAL_BODY_LIMIT = '256kb';

export const SERVICE_AUTHORIZATION_PREFIX = 'Service ';
