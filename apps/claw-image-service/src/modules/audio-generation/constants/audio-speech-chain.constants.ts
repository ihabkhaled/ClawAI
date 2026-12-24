import { AUDIO_PROVIDER_OPENROUTER, AUDIO_PROVIDER_XAI } from '../../../common/constants';
import { AudioFailureCode } from '../../../common/enums';

/** Price key of xAI text to speech: the vendor publishes no model id for it (not verified). */
export const AUDIO_SPEECH_MODEL_XAI = 'grok-tts';

/** The ids that tell which vendor serves a speech model: `gemini-...`, `vendor/model` (OpenRouter). */
export const AUDIO_GEMINI_MODEL_PREFIX = 'gemini-';
export const AUDIO_GEMINI_VOICE_CATALOG = 'GEMINI';
export const AUDIO_OPENROUTER_MODEL_SEPARATOR = '/';

/** These providers bill the characters sent and report no usage. */
export const AUDIO_PER_CHARACTER_PROVIDERS: ReadonlySet<string> = new Set([
  AUDIO_PROVIDER_XAI,
  AUDIO_PROVIDER_OPENROUTER,
]);

/** The price check failed closed at the hold: this entry is skipped, never served free. */
export const AUDIO_UNPRICED_CODE = 'PAYG_MODEL_UNPRICED';

/** A failure with one of these codes ends the walk: another vendor would hit it too. */
export const AUDIO_CHAIN_STOP_CODES: ReadonlySet<string> = new Set([
  AudioFailureCode.CONTENT_REJECTED,
  AudioFailureCode.STORAGE_FAILED,
  AudioFailureCode.AUDIO_TOO_LARGE,
]);

/**
 * A music failure with one of these codes moves to the backup model: the first model is down,
 * over quota or too slow. Never a refused brief, a refused credit or a storage failure.
 */
export const AUDIO_MUSIC_BACKUP_CODES: ReadonlySet<string> = new Set([
  AudioFailureCode.PROVIDER_UNAVAILABLE,
  AudioFailureCode.MODEL_UNAVAILABLE,
  AudioFailureCode.PROVIDER_QUOTA_EXCEEDED,
  AudioFailureCode.GENERATION_TIMED_OUT,
  AUDIO_UNPRICED_CODE,
]);

// invariant(math): the audio-token ceiling a Gemini speech hold may name when another service sizes one; it only caps, the real size is 4 tokens per character
export const AUDIO_SPEECH_CHAIN_WIRE_MAX_TOKENS = 16_384;
