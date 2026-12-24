// Audio generation providers (speech and music). Each borrows the credentials of the
// chat connector of the same vendor, exactly like the IMAGE_* and VIDEO_* providers.
export const AUDIO_PROVIDER_OPENAI = 'AUDIO_OPENAI';
export const AUDIO_PROVIDER_GEMINI = 'AUDIO_GEMINI';
export const AUDIO_PROVIDER_XAI = 'AUDIO_XAI';
export const AUDIO_PROVIDER_OPENROUTER = 'AUDIO_OPENROUTER';
/** Speech only: the ordered voice list is walked, a failure tries the next entry. */
export const AUDIO_PROVIDER_AUTO = 'AUDIO_AUTO';
/** The connector value of AUDIO_AUTO: it names no vendor, each list entry names its own. */
export const AUDIO_AUTO_CONNECTOR = 'AUTO';

/**
 * The chat connector whose credentials each audio provider borrows. Anything absent
 * here is refused as unsupported. There is no local audio provider, so every audio
 * generation is paid and goes through the meter.
 *
 * xAI borrows the GROK connector, like the Grok image and video providers.
 */
export const AUDIO_PROVIDER_CONNECTORS: ReadonlyMap<string, string> = new Map([
  [AUDIO_PROVIDER_OPENAI, 'OPENAI'],
  [AUDIO_PROVIDER_GEMINI, 'GEMINI'],
  [AUDIO_PROVIDER_XAI, 'GROK'],
  [AUDIO_PROVIDER_OPENROUTER, 'OPENROUTER'],
  [AUDIO_PROVIDER_AUTO, AUDIO_AUTO_CONNECTOR],
]);

export const AUDIO_KIND_SPEECH = 'SPEECH';
export const AUDIO_KIND_MUSIC = 'MUSIC';

/** The one model id of AUDIO_AUTO: the list decides the real model of each attempt. */
export const AUDIO_AUTO_MODEL = 'auto';

/**
 * The model used when the caller names none. OpenAI has no entry: tts-1, tts-1-hd and
 * gpt-4o-mini-tts close on 2027-01-06, so no request lands on them by default.
 */
export const AUDIO_DEFAULT_MODELS: ReadonlyMap<string, string> = new Map([
  [`${AUDIO_KIND_SPEECH}:${AUDIO_PROVIDER_AUTO}`, AUDIO_AUTO_MODEL],
  [`${AUDIO_KIND_SPEECH}:${AUDIO_PROVIDER_GEMINI}`, 'gemini-3.8-flash-lite-tts'],
  // The seeded first music model (setting `media.music.firstModel`, which the service reads first).
  [`${AUDIO_KIND_MUSIC}:${AUDIO_PROVIDER_GEMINI}`, 'lyria-4'],
]);
