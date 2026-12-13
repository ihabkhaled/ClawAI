// Code ceilings and fixed input limits. Admin-editable values live in HighlightPolicyConfig; the
// policy validator never accepts a value above a ceiling here.

export const HIGHLIGHT_SOURCE_SECONDS_CEILING = 21_600;
export const HIGHLIGHT_CLIP_COUNT_CEILING = 50;
export const HIGHLIGHT_CLIP_MIN_MS_FLOOR = 15_000;
export const HIGHLIGHT_CLIP_MAX_MS_CEILING = 180_000;
export const HIGHLIGHT_PICKS_MIN = 3;
export const HIGHLIGHT_PICKS_MAX = 5;
/**
 * No pick has to read images (owner decision 2026-12-01): clips are chosen from the speech and the
 * platform vision chain's frame notes, and the frame check answers UNAVAILABLE with fewer than two
 * seeing judges. An administrator may still ask for a minimum (policy `minVisionModels`).
 */
export const HIGHLIGHT_VISION_PICKS_MIN = 0;
export const HIGHLIGHT_JUDGES_MIN = 2;

export const HIGHLIGHT_SOURCE_URL_MAX_CHARS = 2048;
export const HIGHLIGHT_USER_NOTE_MAX_CHARS = 500;
/** The user's wording request for titles, descriptions, tags and translated captions (ADR-270). */
export const HIGHLIGHT_STYLE_INSTRUCTIONS_MAX_CHARS = 500;
export const HIGHLIGHT_IDEMPOTENCY_KEY_MAX_CHARS = 128;
export const HIGHLIGHT_JOB_LIST_MAX_LIMIT = 50;
export const HIGHLIGHT_JOB_LIST_DEFAULT_LIMIT = 20;

/** Title: code points. Description: UTF-8 bytes. Tags: one comma-separated string. */
export const HIGHLIGHT_TITLE_MAX_CHARS = 100;
export const HIGHLIGHT_DESCRIPTION_MAX_BYTES = 5000;
export const HIGHLIGHT_TAGS_MAX_CHARS = 500;

export const HIGHLIGHT_PROBE_TOKEN_TTL_MS = 10 * 60_000;
export const HIGHLIGHT_MEDIA_TOKEN_TTL_MS = 10 * 60_000;
/** A download link lives longer: an interrupted download resumes on the same address. */
export const HIGHLIGHT_MEDIA_DOWNLOAD_TOKEN_TTL_MS = 60 * 60_000;

/** Images on one model call: JPEG only. */
export const HIGHLIGHT_MODEL_IMAGE_MIME_TYPE = 'image/jpeg';
// invariant(provider-limit): 8 candidates a judge call, each with its sweep sheet and its close look (ADR-237 amendment 2026-12-13); the gateway and the chat provider cap images on one call.
export const HIGHLIGHT_MODEL_MAX_IMAGES = 16;
export const HIGHLIGHT_MODEL_MAX_IMAGE_BYTES = 300 * 1024;
/**
 * One judge call may carry 8 sweep sheets (300 KB at most) and 8 close-look sheets (200 KB at most): 4,000 KB.
 * As base64 with the prompt it stays inside the gateway's 6 MiB body ceiling.
 */
// invariant(provider-limit): the gateway body ceiling is 6 MiB and base64 adds a third.
export const HIGHLIGHT_MODEL_MAX_TOTAL_IMAGE_BYTES = 4 * 1024 * 1024;

/**
 * The ceilings of the two shortlist settings (`candidatesPerClip`, `maxCandidates`). The stored
 * results of CANDIDATES and JUDGE hold at most `HIGHLIGHT_MAX_CANDIDATES_CEILING` candidates, so a
 * policy version can never ask for more than a result can carry.
 */
export const HIGHLIGHT_CANDIDATES_PER_CLIP_CEILING = 10;
// invariant(db-column): the stored CANDIDATES merge result and JUDGE verdicts are bounded by this many entries; the policy bound for maxCandidates cannot exceed it.
export const HIGHLIGHT_MAX_CANDIDATES_CEILING = 300;
/** The internal chat generate limits the picked-model calls must fit. */
export const HIGHLIGHT_MODEL_MAX_SYSTEM_CHARS = 10_000;
export const HIGHLIGHT_MODEL_MAX_USER_CHARS = 200_000;
