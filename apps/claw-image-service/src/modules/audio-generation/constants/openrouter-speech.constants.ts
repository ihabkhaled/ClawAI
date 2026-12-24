import { getConnectorPreset } from '@claw/shared-utilities';

export const OPENROUTER_DEFAULT_BASE_URL = getConnectorPreset('OPENROUTER')?.defaultBaseUrl ?? '';

// invariant(provider-limit): conservative chunk size for a model whose limit is not published to us
export const OPENROUTER_SPEECH_FALLBACK_MAX_CHARACTERS = 2_000;

// invariant(provider-limit): per-request input limits OpenRouter documents for these models
export const OPENROUTER_SPEECH_MODEL_MAX_CHARACTERS: ReadonlyMap<string, number> = new Map([
  ['elevenlabs/eleven-v3', 5_000],
  ['bytedance-seed/seed-audio-1-5', 3_000],
  ['heygen/heygen-voice-1', 10_000],
]);

export const OPENROUTER_SPEECH_RESPONSE_FORMAT = 'mp3';

export const OPENROUTER_SPEECH_SENTENCE_END =
  /[.!?\u061F\u06D4\u0964\u3002\uFF01\uFF1F\u2026]["')\]\u201D\u00BB]*\s+/gu;
