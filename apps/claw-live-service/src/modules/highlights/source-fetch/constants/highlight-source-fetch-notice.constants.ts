// The admin notice of a paid fetch service that refuses the account's plan (ADR-302 amendment).

// invariant(wire): one notice per call kind per UTC day; the key is what auth de-duplicates on.
export const HIGHLIGHT_SOURCE_FETCH_NOTICE_KEY_PREFIX = 'highlight.source_fetch.plan_limit:';
// invariant(wire): the admin page that holds the fetch service card.
export const HIGHLIGHT_SOURCE_FETCH_NOTICE_LINK = '/admin/highlights';
