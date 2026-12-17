// invariant(wire): the windows the overview endpoint accepts; the allow-list keeps every aggregate on the createdAt index.
export const DEEP_DASHBOARD_WINDOW_DAYS = [1, 7, 14, 30] as const;

// invariant(wire): the window an overview request without `days` gets (one of the allowed windows).
export const DEEP_DASHBOARD_DEFAULT_DAYS = 7;

// invariant(wire): page sizes of the all-users table, CONTRACTS section 4, the same as the user's table.
export const DEEP_ADMIN_PAGE_SIZES = [10, 25, 50, 100] as const;

// invariant(wire): the size a list request without `limit` gets (one of the allowed sizes).
export const DEEP_ADMIN_DEFAULT_PAGE_SIZE = 25;

// invariant(security): deepest page accepted, so a request cannot force an absurd OFFSET scan.
export const DEEP_ADMIN_MAX_PAGE = 1000;

// invariant(security): longest search text; the search is an exact id, so longer text is never valid input.
export const DEEP_ADMIN_SEARCH_MAX_CHARS = 64;

// invariant(security): a list without a search or `from` looks back this long, so it never scans the whole table.
export const DEEP_ADMIN_LIST_DEFAULT_WINDOW_DAYS = 90;

// invariant(wire): the most failure reasons or routes one overview reply names; stops an unbounded group-by reply.
export const DEEP_DASHBOARD_MAX_REASONS = 20;

// invariant(unit): milliseconds in one day.
export const DEEP_DASHBOARD_MS_PER_DAY = 86_400_000;

// invariant(unit): milliseconds in one second.
export const DEEP_DASHBOARD_MS_PER_SECOND = 1000;
