// The admin settings of the paid fetch service (ADR-302): what seals the token and what guards the routes.

// invariant(security): the first parts of the sealed token's additional authenticated data, so a copy of
// the cipher put in any other row or column does not open.
export const HIGHLIGHT_SOURCE_FETCH_AAD_TABLE = 'highlight_source_fetch_config';
export const HIGHLIGHT_SOURCE_FETCH_AAD_COLUMN = 'api_token';

// invariant(security): the admin test calls the vendor with the stored key; a stuck button must not
// become a loop of vendor calls. The call itself is free, so this is not a spend limit.
export const HIGHLIGHT_SOURCE_FETCH_TEST_THROTTLE = { default: { limit: 6, ttl: 60_000 } };
