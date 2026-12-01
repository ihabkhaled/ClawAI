// Real replies of Gemini's OpenAI-compatible surface, measured 2026-12-01 (a clip-text call of
// 2,171 prompt tokens and one video frame). `usage`, `finish_reason`, `model` and the message's
// keys are exact; the reply text and the thought signature are shortened.

const signature = { google: { thought_signature: 'ErUOCrIOshortened' } };

/** 3.1 Pro at `low` with the 1,536 clip-text budget: 1,357 hidden tokens, cut off. */
export const GEMINI_PRO_CUT_OFF_REPLY = {
  object: 'chat.completion',
  model: 'gemini-3.1-pro-preview',
  choices: [
    {
      index: 0,
      finish_reason: 'length',
      message: { role: 'assistant', content: '```json\n{\n  "title": "', extra_content: signature },
    },
  ],
  usage: { completion_tokens: 175, prompt_tokens: 2171, total_tokens: 3703 },
};

/** 3 Flash with no setting and a 40 token budget: all thinking, a message with no `content` key. */
export const GEMINI_ONLY_THINKING_REPLY = {
  object: 'chat.completion',
  model: 'gemini-3-flash-preview',
  choices: [{ index: 0, finish_reason: 'length', message: { role: 'assistant' } }],
  usage: { completion_tokens: 0, prompt_tokens: 2171, total_tokens: 2207 },
};

/** 3 Flash with no setting on a video frame at Live's 400 budget: 382 hidden tokens, cut off. */
export const GEMINI_VISION_CUT_OFF_REPLY = {
  object: 'chat.completion',
  model: 'gemini-3-flash-preview',
  choices: [
    {
      index: 0,
      finish_reason: 'length',
      message: {
        role: 'assistant',
        content: '{"visible": true, "description": "The frame consists of six',
        extra_content: signature,
      },
    },
  ],
  usage: { completion_tokens: 14, prompt_tokens: 1171, total_tokens: 1567 },
};

/** 3.1 Flash Lite, the default platform model: it does not think by default. */
export const GEMINI_LITE_REPLY = {
  object: 'chat.completion',
  model: 'gemini-3.1-flash-lite',
  choices: [
    {
      index: 0,
      finish_reason: 'stop',
      message: {
        role: 'assistant',
        content: '{"visible": true, "description": "Vertical colour stripes."}',
        extra_content: signature,
      },
    },
  ],
  usage: { completion_tokens: 53, prompt_tokens: 1171, total_tokens: 1224 },
};
