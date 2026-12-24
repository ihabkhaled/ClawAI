export const DECISION_DEFAULT_MODEL = 'gemini-decision-2';
export const DECISION_PATH = '/decisions';
// invariant(provider-limit): the documented bound of the Gemini decision request
export const DECISION_MAX_QUESTIONS = 1000;
export const DECISION_QUESTION_KEY_PATTERN = /^[A-Za-z0-9_-]{1,64}$/u;
// invariant(provider-limit): the documented bound of the Gemini decision request
export const DECISION_SCORE_LEVELS_MIN = 2;
// invariant(provider-limit): the documented bound of the Gemini decision request
export const DECISION_SCORE_LEVELS_MAX = 255;
// invariant(provider-limit): the documented bound of the Gemini decision request
export const DECISION_CHOICE_OPTIONS_MIN = 2;
// invariant(provider-limit): the documented bound of the Gemini decision request
export const DECISION_CHOICE_OPTIONS_MAX = 255;
// invariant(provider-limit): the documented bound of the Gemini decision request
export const DECISION_OPTION_KEY_MAX = 128;
// invariant(provider-limit): the documented bound of the Gemini decision request
export const DECISION_INLINE_BYTES_VENDOR_MAX = 100 * 1024 * 1024;
export const DECISION_IMAGE_MIME_TYPES: ReadonlySet<string> = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
]);
export const DECISION_SAFETY_ERROR_CODES: ReadonlySet<string> = new Set([
  'safety',
  'prohibited_content',
  'blocklist',
  'image_safety',
  'content_blocked',
]);
export const TOKENS_PER_MILLION = 1_000_000;
