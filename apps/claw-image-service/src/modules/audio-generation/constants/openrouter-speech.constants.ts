import { getConnectorPreset } from '@claw/shared-utilities';

import type {
  OpenRouterSpeedRange,
  OpenRouterVoiceCatalog,
} from '../types/openrouter-speech.types';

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

// invariant(vendor-catalog): `supported_voices` of OpenRouter's public list (GET /models?output_modalities=speech,
// read 2026-12-24). OpenRouter refuses a call with no voice unless the vendor has a default, so every model here
// is always sent one. The list says nothing about which ElevenLabs voice suits Arabic; `sarah` is our choice.
const ELEVENLABS_VOICES: OpenRouterVoiceCatalog = {
  defaultVoice: 'sarah',
  voices: [
    'george',
    'sarah',
    'adam',
    'alice',
    'bella',
    'bill',
    'brian',
    'callum',
    'charlie',
    'chris',
    'daniel',
    'eric',
    'harry',
    'jessica',
    'laura',
    'liam',
    'lily',
    'matilda',
    'river',
    'roger',
    'will',
  ],
};

// invariant(vendor-catalog): all of qwen-audio-3.1-tts-plus, and the same four on the flash model
const QWEN_VOICES: OpenRouterVoiceCatalog = {
  defaultVoice: 'longanhuan_v3.1',
  voices: ['longanhuan_v3.1', 'longanlingxin_v3.1', 'longanfengyue_v3.1', 'xunanchuan_v3.1'],
};

/** Every ElevenLabs model on OpenRouter lists the same voices. */
export const OPENROUTER_ELEVENLABS_PREFIX = 'elevenlabs/';

/** Keyed by model id, or by the ElevenLabs prefix. A model that is not here is sent no voice. */
export const OPENROUTER_SPEECH_VOICE_CATALOGS: ReadonlyMap<string, OpenRouterVoiceCatalog> =
  new Map([
    [OPENROUTER_ELEVENLABS_PREFIX, ELEVENLABS_VOICES],
    ['qwen/qwen-audio-3.1-tts-plus', QWEN_VOICES],
    ['qwen/qwen-audio-3.1-tts-flash', QWEN_VOICES],
    [
      'x-ai/grok-voice-tts-1.0',
      { defaultVoice: 'eve', voices: ['eve', 'ara', 'rex', 'sal', 'leo'] },
    ],
  ]);

/** Models whose public entry lists no `speed`: OpenRouter may refuse the call with one, so none is sent. */
export const OPENROUTER_NO_SPEED_MODEL_PREFIX = 'elevenlabs/eleven-v4';

// invariant(provider-limit): the `speed` range OpenRouter's speech model list publishes per model (read
// 2026-12-24), keyed by model id prefix; a model not here gets the speed as asked
export const OPENROUTER_SPEECH_SPEED_RANGES: ReadonlyArray<OpenRouterSpeedRange> = [
  { prefix: OPENROUTER_ELEVENLABS_PREFIX, min: 0.7, max: 1.2 },
  { prefix: 'x-ai/grok-voice-tts-1.0', min: 0.7, max: 1.5 },
];

/** The models we offer that list `instructions` (the delivery style); the others are never sent it. */
export const OPENROUTER_INSTRUCTION_MODELS: ReadonlySet<string> = new Set([
  'qwen/qwen-audio-3.1-tts-plus',
  'qwen/qwen-audio-3.1-tts-flash',
]);
