/** Gemini 3.8 TTS is served by the Interactions endpoint only (aistudio.google.com/docs/speech-generation). */
export const GEMINI_TTS_INTERACTIONS_MODEL_PREFIX = 'gemini-3.8-';

export const GEMINI_TTS_INTERACTIONS_PATH = '/interactions';

export const GEMINI_TTS_USER_INPUT_TYPE = 'user_input';
export const GEMINI_TTS_TEXT_TYPE = 'text';
export const GEMINI_TTS_AUDIO_TYPE = 'audio';
export const GEMINI_TTS_SPEECH_METADATA_TYPE = 'speech_metadata';
export const GEMINI_TTS_MODEL_OUTPUT_STEP = 'model_output';
export const GEMINI_TTS_RESPONSE_MIME_WAV = 'audio/wav';

export const SPEECH_SENTENCE_END_PATTERN =
  /[^.!?\u2026\u3002\uff01\uff1f\u061f\u06d4\u0964\n]+(?:[.!?\u2026\u3002\uff01\uff1f\u061f\u06d4\u0964]+["')\]\u201d\u00bb]*\s*|\n\s*|$)|[.!?\u2026\u3002\uff01\uff1f\u061f\u06d4\u0964\n]+\s*/gu;
export const SPEECH_WHITESPACE_PATTERN = /\s/u;
