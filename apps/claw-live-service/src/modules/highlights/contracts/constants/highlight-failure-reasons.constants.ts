/** The most named reasons a failed job stores (`highlight_jobs.failure_reasons`), so the column stays small. */
// invariant(db-column): bounds the stored JSON array; one entry for each stage, code, side and pick is at most 6 stages x 5 picks x a few codes.
export const HIGHLIGHT_FAILURE_REASONS_MAX = 24;
/** A provider or model name in a stored reason is cut here (the picks are already bounded at their own columns). */
// invariant(db-column): the pick columns are text; a reason never carries more than this of a name.
export const HIGHLIGHT_FAILURE_REASON_NAME_MAX_CHARS = 120;
