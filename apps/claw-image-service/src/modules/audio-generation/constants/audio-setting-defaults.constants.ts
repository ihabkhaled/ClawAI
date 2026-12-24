import { AUDIO_SPEECH_MODEL_XAI } from './audio-speech-chain.constants';

/**
 * The seeded value of every speech and music setting. The registry (`settings/audio.settings.ts`)
 * seeds these and `AudioSettingsService` serves them when the registry cannot be read, so a
 * missing table never means "no limit" and never means "no voice".
 */
export const AUDIO_SPEECH_VOICE_DEFAULT_MODELS: readonly string[] = [
  // Grok first: it names Egyptian Arabic (ar-EG). The owner may reorder after listening.
  AUDIO_SPEECH_MODEL_XAI,
  'elevenlabs/eleven-v4-turbo',
  'gemini-3.8-flash-tts',
  'gemini-3.8-flash-lite-tts',
];

/** Longest text sent to a vendor in one call; longer text is cut at sentence ends. */
export const AUDIO_SPEECH_CHUNK_LETTERS_DEFAULT = 2_000;
// invariant(math): the lowest or highest value its registry setting accepts, a bound of the setting itself
export const AUDIO_SPEECH_CHUNK_LETTERS_MIN = 200;
// invariant(math): the lowest or highest value its registry setting accepts, a bound of the setting itself
export const AUDIO_SPEECH_CHUNK_LETTERS_MAX = 20_000;

// invariant(math): the seeded default of its registry setting, which admins edit
export const AUDIO_STYLE_MAX_LETTERS_DEFAULT = 200;
// invariant(math): the lowest or highest value its registry setting accepts, a bound of the setting itself
export const AUDIO_STYLE_MAX_LETTERS_MIN = 1;
// invariant(math): the lowest or highest value its registry setting accepts, a bound of the setting itself
export const AUDIO_STYLE_MAX_LETTERS_MAX = 2_000;

/** One speech vendor call may wait this long. */
// invariant(math): the seeded default of its registry setting, which admins edit
export const AUDIO_SPEECH_TIMEOUT_SECONDS_DEFAULT = 180;
/** Lyria 4 answers in up to about 5 minutes (vendor-google.md: client timeout about 300 s). */
// invariant(math): the seeded default of its registry setting, which admins edit
export const AUDIO_MUSIC_TIMEOUT_SECONDS_DEFAULT = 300;
// invariant(math): the lowest or highest value its registry setting accepts, a bound of the setting itself
export const AUDIO_TIMEOUT_SECONDS_MIN = 30;
// invariant(math): the stale-job sweep window is built on this ceiling, so no admin value may pass it
export const AUDIO_TIMEOUT_SECONDS_MAX = 300;

export const AUDIO_MUSIC_FIRST_MODEL_DEFAULT = 'lyria-4';
export const AUDIO_MUSIC_BACKUP_MODEL_DEFAULT = 'lyria-3.5';
// invariant(math): the seeded default of its registry setting, which admins edit
export const AUDIO_MUSIC_MAX_LETTERS_DEFAULT = 4_000;
// invariant(math): the lowest or highest value its registry setting accepts, a bound of the setting itself
export const AUDIO_MUSIC_MAX_LETTERS_MIN = 100;
// invariant(math): the lowest or highest value its registry setting accepts, a bound of the setting itself
export const AUDIO_MUSIC_MAX_LETTERS_MAX = 20_000;

export const AUDIO_SPEECH_MODEL_ROLE = 'speech-synthesis';
export const AUDIO_MUSIC_MODEL_ROLE = 'music-generation';

/** Seconds to milliseconds: the timeout settings are whole seconds. */
export const AUDIO_MS_PER_SECOND = 1_000;
