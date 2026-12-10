// The Responses API refuses a `max_output_tokens` below this.
export const OPENAI_RESPONSES_MIN_OUTPUT_TOKENS = 16;

// Captures the media type and its subtype from a data URL.
export const OPENAI_RESPONSES_DATA_URL_PATTERN = /^data:([a-z]+\/([\w.+-]+))[;,]/iu;

// `input_file` needs a filename; the Chat Completions part carries none.
export const OPENAI_RESPONSES_FILE_BASENAME = 'attachment';
