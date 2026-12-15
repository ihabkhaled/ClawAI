// The shape and size of every model call to one of the user's picks. The estimate the user approves
// prices exactly these sizes, and CANDIDATES, JUDGE and COPY must stay inside them, or the
// estimate's high value stops being an upper bound.

/**
 * CANDIDATES shortlists `max(clips, min(clips x candidatesPerClip, maxCandidates))` candidates (policy settings,
 * defaults 5 and 150; `highlightShortlistSize`). JUDGE reads 8 per batch, so a pick makes
 * `ceil(shortlist / 8)` judge calls and the estimate prices exactly that many for each pick.
 */
export const HIGHLIGHT_CANDIDATES_PER_BATCH = 8;

/**
 * One judge batch call. A seeing judge gets two images for each candidate of its batch: the sweep sheet
 * that holds the payoff and the candidate's own close-look sheet (ADR-237 amendment 2026-12-13).
 */
export const HIGHLIGHT_JUDGE_CALL_MAX_PROMPT_CHARS = 36_000;
export const HIGHLIGHT_JUDGE_IMAGES_PER_CANDIDATE = 2;
// invariant(math): one sweep sheet and one close look for each candidate of a batch; the estimate sizes a seeing judge call at exactly this.
export const HIGHLIGHT_JUDGE_CALL_MAX_IMAGES =
  HIGHLIGHT_CANDIDATES_PER_BATCH * HIGHLIGHT_JUDGE_IMAGES_PER_CANDIDATE;
export const HIGHLIGHT_JUDGE_CALL_MAX_OUTPUT_TOKENS = 4096;

/** One copy call, per clip. */
export const HIGHLIGHT_COPY_CALL_MAX_PROMPT_CHARS = 12_000;
export const HIGHLIGHT_COPY_CALL_MAX_OUTPUT_TOKENS = 1536;

// ---------------------------------------------------------------------------------------------
// The platform-paid calls of the 2026-12-13 quality wave, which the estimate also prices (owner
// decision: the extra cost goes in the user's estimate). They are not picks: they are sized here, once,
// at what the call sends and the reply it needs, and priced at the platform's own first model of the
// matching chain. A spec ties each size to the code that makes the call, so a size cannot drift.
// ---------------------------------------------------------------------------------------------

// invariant(unit): milliseconds in a second, for the platform call counts below.
export const HIGHLIGHT_PLATFORM_MS_PER_SECOND = 1000;

/**
 * Per-clip research (COPY `research:R`): one web search and one platform TEXT call for EVERY selected clip.
 * Only the text call has a price; a search has no known cost.
 */
// invariant(provider-limit): the largest prompt of the research text call, equal to HIGHLIGHT_CLIP_RESEARCH_PROMPT_CHARS in copy/.
export const HIGHLIGHT_CLIP_RESEARCH_CALL_MAX_PROMPT_CHARS = 8_000;
// invariant(provider-limit): the largest reply of the research text call, equal to HIGHLIGHT_CLIP_RESEARCH_OUTPUT_TOKENS in copy/.
export const HIGHLIGHT_CLIP_RESEARCH_CALL_MAX_OUTPUT_TOKENS = 900;

/**
 * Caption correction (RENDER): one platform TEXT call for each batch of lines of a clip, and one retry on
 * an invalid reply. A clip says about one line (a sentence) every 2 seconds at the most, so a 3-minute
 * clip is 90 lines, which is two batches.
 */
// invariant(provider-limit): lines in one correction call, equal to HIGHLIGHT_CAPTION_CORRECTION_BATCH in render/.
export const HIGHLIGHT_CAPTION_CORRECTION_CALL_LINES = 60;
// invariant(math): one try and one retry on an invalid reply, equal to HIGHLIGHT_CAPTION_CORRECTION_ATTEMPTS in render/.
export const HIGHLIGHT_CAPTION_CORRECTION_CALL_ATTEMPTS = 2;
// invariant(unit): a spoken sentence is at least about 2 seconds, so a clip never has more lines than this rate gives.
export const HIGHLIGHT_CAPTION_LINE_SECONDS = 2;
// invariant(math): 60 lines of about 150 characters, six context lines, the fixed prompt and 40 research terms.
export const HIGHLIGHT_CAPTION_CORRECTION_CALL_MAX_PROMPT_CHARS = 15_000;
// invariant(math): the reply lists only changed lines, about 40 tokens each, so 60 changed lines are under this.
export const HIGHLIGHT_CAPTION_CORRECTION_CALL_MAX_OUTPUT_TOKENS = 2_400;

/**
 * A clip heard again (RENDER, `speechClip` chain): one speech call for each piece, pieces of at most 12 s
 * cut at the clip's pauses and about 8 s on average, so about `clip length / 8 s` calls a clip. The
 * gateway's own ceiling for a clip (`ceil(length / 5 s) + 1` pieces, 4 attempts each) is far above this.
 */
// invariant(math): the average length of a piece cut at pauses with a 12 s maximum; the calls of a clip are its length over this.
export const HIGHLIGHT_REHEAR_PIECE_SECONDS = 8;
// invariant(provider-limit): Gemini bills audio input at 32 tokens a second, the same figure chat-service sizes native audio with.
export const HIGHLIGHT_AUDIO_TOKENS_PER_SECOND = 32;
// invariant(math): a 12 s piece is 384 audio tokens, plus the 600-character context line (200 tokens), at 3 characters a token.
export const HIGHLIGHT_REHEAR_CALL_MAX_PROMPT_CHARS = 2_000;
// invariant(math): twelve seconds of speech is about 40 words, so 512 tokens of text is a wide bound.
export const HIGHLIGHT_REHEAR_CALL_MAX_OUTPUT_TOKENS = 512;

/**
 * The sweep (SCAN writes it, OBSERVE views it) is 2 frames a second, 16 to a sheet: 8 s of source a sheet.
 * It was 1 frame a second, 16 s a sheet, until 2026-12-13, so the added sheets are the difference, viewed
 * 8 sheets to a request.
 */
// invariant(math): 16 frames a sheet at 2 frames a second; a spec ties it to the sweep layout.
export const HIGHLIGHT_SWEEP_SECONDS_PER_SHEET = 8;
// invariant(math): the sweep before the 2026-12-13 change, 1 frame a second; the estimate prices only what was added.
export const HIGHLIGHT_SWEEP_SECONDS_PER_SHEET_BEFORE = 16;
// invariant(provider-limit): sheets in one OBSERVE request, equal to HIGHLIGHT_OBSERVE_SHEETS_PER_REQUEST in analysis/.
export const HIGHLIGHT_OBSERVE_CALL_SHEETS = 8;
// invariant(math): 12,000 characters of speech, 6,000 of research brief and the fixed prompt.
export const HIGHLIGHT_OBSERVE_CALL_MAX_PROMPT_CHARS = 20_000;
// invariant(provider-limit): the largest reply of one OBSERVE request, equal to HIGHLIGHT_OBSERVE_MAX_OUTPUT_TOKENS in analysis/.
export const HIGHLIGHT_OBSERVE_CALL_MAX_OUTPUT_TOKENS = 4_000;

/**
 * A picked call's request id is at most this long: a replacement model's attempt appends
 * HIGHLIGHT_PICK_REPLACEMENT_SUFFIX and its repair call HIGHLIGHT_MODEL_REPAIR_SUFFIX, and both
 * must still fit auth's 128-character requestId (118 + 3 + 7 = 128).
 */
export const HIGHLIGHT_MODEL_REQUEST_ID_MAX_CHARS = 118;
export const HIGHLIGHT_MODEL_REPAIR_SUFFIX = ':repair';
/**
 * ADR-305: a JSON reply that ran into its output limit is asked once more with this many times the output
 * room, never above HIGHLIGHT_MODEL_MAX_OUTPUT_TOKENS (chat's own ceiling). The hold and the reservation of
 * that retry are sized at the larger room, so chat and live stay consistent.
 */
// invariant(math): twice the room; the judge verdict that was cut at 4096 tokens fits in 8192, and the ceiling bounds it for any caller.
export const HIGHLIGHT_CUT_OFF_RETRY_FACTOR = 2;
/** ADR-255: the attempt of replacement N of a pick is `<request id>:f<N>` (N is 1 or 2). */
export const HIGHLIGHT_PICK_REPLACEMENT_SUFFIX = ':f';
/**
 * Added to the user prompt when a reply could not be read and is asked for once more. A caller that
 * fits a prompt to the bounds above leaves room for it.
 */
export const HIGHLIGHT_MODEL_REPAIR_INSTRUCTION =
  'Your previous reply could not be read. Reply with one valid JSON value in the requested shape and nothing else.';
