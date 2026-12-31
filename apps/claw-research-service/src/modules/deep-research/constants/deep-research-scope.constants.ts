/** Languages asked for in one planner call. */
export const DEEP_SCOPE_LANGUAGE_BATCH = 14; // invariant(provider-limit): one reply stays well inside the output limit

/** Days each preset reaches back. */
// invariant(math): calendar length of each preset
export const DEEP_DATE_SCOPE_DAYS = { day: 1, week: 7, month: 31, year: 366 } as const;

/** An event older than this is history: contemporary and later sources both count, so no window. */
export const DEEP_HISTORICAL_EVENT_DAYS = 366; // invariant(math): one calendar year, the widest preset

/** How long before a recent event the window starts, for reports that led up to it. */
export const DEEP_EVENT_LEAD_DAYS = 30; // invariant(math): one calendar month of lead-up
