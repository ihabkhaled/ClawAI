// Finish reasons `classifyModelTurn` reads. Provider replies are mapped to the
// OpenAI-style words before this point; the other spellings are what an
// unmapped gateway or Gemini's native reply (lower-cased) can still send.

export const MODEL_TURN_CANCELLED_FINISH_REASON = 'cancelled';

/** "The output limit cut the answer". */
export const MODEL_TURN_LENGTH_FINISH_REASONS: ReadonlySet<string> = new Set([
  'length',
  'max_tokens',
  'MAX_TOKENS',
]);

/** "The model or the provider's filter refused". */
export const MODEL_TURN_REFUSAL_FINISH_REASONS: ReadonlySet<string> = new Set([
  'content_filter',
  'refusal',
  'safety',
  'recitation',
  'prohibited_content',
  'blocklist',
  'spii',
]);
