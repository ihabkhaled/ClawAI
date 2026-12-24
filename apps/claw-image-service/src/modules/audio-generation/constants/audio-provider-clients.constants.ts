import { synthesizeLyria } from '../adapters/gemini-lyria.adapter';
import { synthesizeGeminiSpeech } from '../adapters/gemini-speech.adapter';
import { synthesizeOpenAiSpeech } from '../adapters/openai-speech.adapter';
import { synthesizeOpenRouterSpeech } from '../adapters/openrouter-speech.adapter';
import { synthesizeXaiSpeech } from '../adapters/xai-speech.adapter';
import type { AudioProviderClient } from '../types/audio-generation.types';

export const openAiSpeechClient: AudioProviderClient = { synthesize: synthesizeOpenAiSpeech };
export const geminiSpeechClient: AudioProviderClient = { synthesize: synthesizeGeminiSpeech };
export const xaiSpeechClient: AudioProviderClient = { synthesize: synthesizeXaiSpeech };
export const openRouterSpeechClient: AudioProviderClient = {
  synthesize: (config, request) => synthesizeOpenRouterSpeech(config, request),
};
export const geminiLyriaClient: AudioProviderClient = { synthesize: synthesizeLyria };

/** `<KIND>:<PROVIDER>` to the adapter that serves it. Anything absent is unsupported. */
export const AUDIO_CLIENTS: ReadonlyMap<string, AudioProviderClient> = new Map([
  ['SPEECH:AUDIO_OPENAI', openAiSpeechClient],
  ['SPEECH:AUDIO_GEMINI', geminiSpeechClient],
  ['SPEECH:AUDIO_XAI', xaiSpeechClient],
  ['SPEECH:AUDIO_OPENROUTER', openRouterSpeechClient],
  ['MUSIC:AUDIO_GEMINI', geminiLyriaClient],
]);
