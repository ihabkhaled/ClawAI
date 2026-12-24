export type AudioSpeechChainEntry = {
  /** The concrete audio provider of this attempt, never AUDIO_AUTO. */
  provider: string;
  /** The model id the provider is called with and the price row is keyed by. */
  model: string;
  /** The shared voice catalog this entry speaks with (`@claw/shared-constants`). */
  voiceCatalog?: string;
  /** Voice names this vendor is known to take; a voice outside both lists is dropped. */
  vendorVoices?: readonly string[];
  /** Sent when the pick is not one of `vendorVoices`; absent, the adapter or the vendor picks. */
  defaultVoice?: string;
};

/**
 * One voice of the speech list as another service (chat-service "Read aloud") reads it: the same
 * shape as routing-service's TTS_VOICE row, with the CONNECTOR name as provider.
 */
export type AudioSpeechChainWire = {
  provider: string;
  modelAlias: string;
  timeoutMs: number;
  maxTokens: number;
};
