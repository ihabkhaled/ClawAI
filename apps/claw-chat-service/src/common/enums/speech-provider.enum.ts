/**
 * The providers "Read aloud" (text-to-speech, multimodal batch 9) can call.
 * A TTS_VOICE candidate on any other provider is skipped: chat-service has no
 * speech adapter for it and would otherwise fail every request.
 */
export enum SpeechProvider {
  GEMINI = 'GEMINI',
  OPENAI = 'OPENAI',
  /** xAI text to speech, called direct through the GROK connector (per character). */
  GROK = 'GROK',
  /** `vendor/model` speech models through the OPENROUTER connector, e.g. ElevenLabs (per character). */
  OPENROUTER = 'OPENROUTER',
  /** The free local container (speaches, ADR-128): not a connector, never metered. */
  LOCAL = 'LOCAL',
}
