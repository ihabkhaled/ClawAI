/** Content codings the pinned client advertises and decodes itself. */
export const PINNED_FETCH_ACCEPT_ENCODING = 'gzip, deflate, br';

/** Statuses that never carry a body; `Response` refuses a body for them. */
export const BODYLESS_STATUSES: ReadonlySet<number> = new Set([204, 205, 304]);
