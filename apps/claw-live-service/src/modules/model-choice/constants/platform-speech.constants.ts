/**
 * The connectors a speech chain may name: file-service has an audio adapter for these two only
 * (its `TRANSCRIPTION_PROVIDER_PRIORITY`). OpenAI hears with a model file-service fixes itself, so an
 * OpenAI entry picks the provider, not the model. Change this only together with file-service.
 */
export const PLATFORM_SPEECH_CONNECTORS: readonly string[] = ['GEMINI', 'OPENAI'];

/** The modality connector-service puts in a snapshot row's `modalitiesIn` for a model that hears audio. */
export const PLATFORM_AUDIO_INPUT_MODALITY = 'AUDIO';

/** How long an admin save waits for connector-service's catalogue to say whether a speech model hears audio. */
// invariant(wire): an admin save is a request a person waits on, so the catalogue read must answer well inside it.
export const PLATFORM_AUDIO_CATALOG_TIMEOUT_MS = 5_000;
