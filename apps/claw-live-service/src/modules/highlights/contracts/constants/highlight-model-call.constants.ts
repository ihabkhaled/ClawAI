// The shape and size of every model call to one of the user's picks. The estimate the user approves
// prices exactly these sizes, and CANDIDATES, JUDGE and COPY must stay inside them, or the
// estimate's high value stops being an upper bound.

/** CANDIDATES shortlists `max(clips, min(3 x clips, 60))` candidates; JUDGE reads 8 per batch. */
export const HIGHLIGHT_CANDIDATES_PER_CLIP = 3;
export const HIGHLIGHT_MAX_CANDIDATES = 60;
export const HIGHLIGHT_CANDIDATES_PER_BATCH = 8;

/** One judge batch call. */
export const HIGHLIGHT_JUDGE_CALL_MAX_PROMPT_CHARS = 36_000;
export const HIGHLIGHT_JUDGE_CALL_MAX_IMAGES = 8;
export const HIGHLIGHT_JUDGE_CALL_MAX_OUTPUT_TOKENS = 4096;

/** One copy call, per clip. */
export const HIGHLIGHT_COPY_CALL_MAX_PROMPT_CHARS = 12_000;
export const HIGHLIGHT_COPY_CALL_MAX_OUTPUT_TOKENS = 1536;

/**
 * A picked call's request id is at most this long: a replacement model's attempt appends
 * HIGHLIGHT_PICK_REPLACEMENT_SUFFIX and its repair call HIGHLIGHT_MODEL_REPAIR_SUFFIX, and both
 * must still fit auth's 128-character requestId (118 + 3 + 7 = 128).
 */
export const HIGHLIGHT_MODEL_REQUEST_ID_MAX_CHARS = 118;
export const HIGHLIGHT_MODEL_REPAIR_SUFFIX = ':repair';
/** ADR-255: the attempt of replacement N of a pick is `<request id>:f<N>` (N is 1 or 2). */
export const HIGHLIGHT_PICK_REPLACEMENT_SUFFIX = ':f';
/**
 * Added to the user prompt when a reply could not be read and is asked for once more. A caller that
 * fits a prompt to the bounds above leaves room for it.
 */
export const HIGHLIGHT_MODEL_REPAIR_INSTRUCTION =
  'Your previous reply could not be read. Reply with one valid JSON value in the requested shape and nothing else.';
