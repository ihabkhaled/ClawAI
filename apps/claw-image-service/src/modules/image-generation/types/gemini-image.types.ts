export type GeminiInlineData = {
  mimeType: string;
  data: string;
};

export type GeminiPart = {
  text?: string;
  inlineData?: GeminiInlineData;
};

export type GeminiContent = {
  parts: GeminiPart[];
};

export type GeminiCandidate = {
  content?: GeminiContent;
  /** `STOP` for a normal answer; `IMAGE_SAFETY`, `SAFETY`, `PROHIBITED_CONTENT`… for a block. */
  finishReason?: string;
};

/** Present when the PROMPT itself was blocked — then there are no candidates at all. */
export type GeminiPromptFeedback = {
  blockReason?: string;
};

export type GeminiGenerateContentRequest = {
  contents: Array<{ parts: GeminiPart[] }>;
  generationConfig: {
    responseModalities: string[];
    imageConfig?: { aspectRatio?: string; imageSize?: string };
  };
  systemInstruction?: { parts: Array<{ text: string }> };
};

/**
 * Gemini's per-call token accounting, returned on `:generateContent` for image
 * requests exactly as it is for text ones.
 *
 * Declared here rather than read off an `unknown` so the shape is documented at
 * the boundary. `extractGeminiUsage` still does the reading and the clamping —
 * notably that `thoughtsTokenCount` is NOT included in `candidatesTokenCount`
 * and has to be added back, and that `cachedContentTokenCount` IS already inside
 * `promptTokenCount`.
 */
export type GeminiUsageMetadata = {
  promptTokenCount?: number;
  candidatesTokenCount?: number;
  cachedContentTokenCount?: number;
  thoughtsTokenCount?: number;
  totalTokenCount?: number;
};

export type GeminiGenerateContentResponse = {
  candidates?: GeminiCandidate[];
  promptFeedback?: GeminiPromptFeedback;
  usageMetadata?: GeminiUsageMetadata;
};
