/** Express's own default, and right for every route not listed below (TD-032). */
export const JSON_BODY_LIMIT = '100kb';

/**
 * Command output from a device or runner: a result carries 65,536 characters of stdout and as many of
 * stderr (under 800 kB with every character escaped), and a chunk push carries 64 KiB chunks. 1 MB
 * holds about fifteen full chunks; the DTO's ceiling of a hundred is not carried, because this limit
 * applies before the credential can be checked.
 */
export const COMMAND_OUTPUT_BODY_ROUTE =
  /^\/api\/v1\/agent\/(?:commands\/[^/]+\/(?:complete|chunks)|runners\/jobs\/[^/]+\/complete)\/?$/i;
export const COMMAND_OUTPUT_BODY_LIMIT = '1mb';

export const BEARER_AUTHORIZATION_PREFIX = 'Bearer ';
