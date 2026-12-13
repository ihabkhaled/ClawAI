/** Counter names of the platform-paid source calls. */
export const HIGHLIGHT_GATEWAY_SEARCH_COUNTER = 'search';
export const HIGHLIGHT_GATEWAY_SPEECH_COUNTER = 'speech';
/** One counter for each clip: `speech-clip:<clip id>` (the key adds the job). */
export const HIGHLIGHT_GATEWAY_CLIP_SPEECH_COUNTER = 'speech-clip';

/** A RIFF/WAVE header: the only thing the speech route forwards. */
export const HIGHLIGHT_GATEWAY_WAV_RIFF = 'RIFF';
export const HIGHLIGHT_GATEWAY_WAV_FORMAT = 'WAVE';
export const HIGHLIGHT_GATEWAY_WAV_HEADER_BYTES = 12;

/**
 * What the API role tells file-service about a speech call (2026-12-13). The bounds mirror file-service's own
 * (`transcribe-chunk.constants.ts`), which cuts again: these only keep a request from being refused.
 */
// invariant(security): file-service cuts its background text at 600 characters; staying under it keeps the whole text.
export const HIGHLIGHT_SPEECH_CONTEXT_MAX_CHARS = 600;
// invariant(security): a title is one line; the rest of the 600 characters is for the terms.
export const HIGHLIGHT_SPEECH_TITLE_MAX_CHARS = 200;
// invariant(security): one term is a name or a word, never a sentence.
export const HIGHLIGHT_SPEECH_TERM_MAX_CHARS = 40;
// invariant(wire): file-service accepts three preferred models and ignores the rest.
export const HIGHLIGHT_SPEECH_MODELS_MAX = 3;
