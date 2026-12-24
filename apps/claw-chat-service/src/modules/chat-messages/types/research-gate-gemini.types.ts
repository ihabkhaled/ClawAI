/** What one backup Gemini call answered, as the gate reads it. */
export type GeminiGateReply = {
  /** The reply text; null when the model returned none (empty, blocked, or cut off inside its thinking). */
  text: string | null;
  /** Why the model stopped, for the log. Null when the provider did not say. */
  /** The prompt tokens the provider counted; 0 when it reported none. */
  promptTokens: number;
  /** Answer tokens plus hidden thinking tokens, the part the provider bills as output; 0 when none reported. */
  billedOutputTokens: number;
};

/** The body of one OpenAI-compatible Gemini request the gate sends. */
export type GeminiGateRequestBody = {
  model: string;
  messages: Array<{ role: 'user'; content: string }>;
  stream: false;
  temperature: 0;
  max_tokens: number;
  response_format: { type: 'json_object' };
  reasoning_effort?: string;
};
