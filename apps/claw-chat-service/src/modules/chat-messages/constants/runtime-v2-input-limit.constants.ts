// Trimming shape, not a plan limit: how an over-long agent prompt is shortened; the limit itself is the plan's.

/** Newest history rows kept in the first trimming pass: the last three tool steps. */
export const RUNTIME_V2_FIT_RECENT_ROWS = 6;
/** Newest rows never dropped: the current request and its result. */
export const RUNTIME_V2_FIT_LAST_ROWS = 2;
/** Characters of the newest tool result kept before recent history is given up. */
export const RUNTIME_V2_FIT_TAIL_CHARACTERS = 4_000;
export const RUNTIME_V2_FIT_TAIL_PASSES = 8;

export const RUNTIME_V2_FIT_TRIMMED_NOTE =
  "Some earlier steps of this run are left out to fit your plan's per-request input limit. Read again only what you still need.";
export const RUNTIME_V2_FIT_SHORTENED_NOTE =
  "\n[...shortened to fit your plan's per-request input limit; read a smaller range to see the rest...]";
