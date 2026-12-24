import { resolveTtsVoice } from '@claw/shared-constants';

import {
  AUDIO_PROVIDER_CONNECTORS,
  AUDIO_PROVIDER_GEMINI,
  AUDIO_PROVIDER_OPENROUTER,
  AUDIO_PROVIDER_XAI,
} from '../../../common/constants';
import {
  AUDIO_GEMINI_MODEL_PREFIX,
  AUDIO_GEMINI_VOICE_CATALOG,
  AUDIO_OPENROUTER_MODEL_SEPARATOR,
  AUDIO_SPEECH_CHAIN_WIRE_MAX_TOKENS,
  AUDIO_SPEECH_MODEL_XAI,
} from '../constants/audio-speech-chain.constants';
import { XAI_SPEECH_DEFAULT_VOICE, XAI_SPEECH_VOICES } from '../constants/xai-speech.constants';
import type {
  AudioSpeechChainEntry,
  AudioSpeechChainWire,
} from '../types/audio-speech-chain.types';
import { openRouterVoiceCatalog, openRouterVoiceFor } from './openrouter-speech-voice.utility';

/**
 * The list entry a speech model id stands for, or undefined for an id no adapter serves:
 * the xAI price key, a `gemini-` id, or an OpenRouter `vendor/model` id. The provider is
 * worked out from the id so the admin picks a model, never a provider.
 */
export function speechEntryOfModel(model: string): AudioSpeechChainEntry | undefined {
  const id = model.trim();
  if (id === AUDIO_SPEECH_MODEL_XAI) {
    return { provider: AUDIO_PROVIDER_XAI, model: id, vendorVoices: XAI_SPEECH_VOICES };
  }
  if (id.startsWith(AUDIO_GEMINI_MODEL_PREFIX)) {
    return { provider: AUDIO_PROVIDER_GEMINI, model: id, voiceCatalog: AUDIO_GEMINI_VOICE_CATALOG };
  }
  if (id.includes(AUDIO_OPENROUTER_MODEL_SEPARATOR)) {
    const catalog = openRouterVoiceCatalog(id);
    return {
      provider: AUDIO_PROVIDER_OPENROUTER,
      model: id,
      ...(catalog === undefined
        ? {}
        : { vendorVoices: catalog.voices, defaultVoice: catalog.defaultVoice }),
    };
  }
  return undefined;
}

/** The ordered entries of the speech slots: unknown ids and repeats are dropped, order kept. */
export function speechChainOfModels(models: readonly string[]): AudioSpeechChainEntry[] {
  const seen = new Set<string>();
  const entries: AudioSpeechChainEntry[] = [];
  for (const model of models) {
    const entry = speechEntryOfModel(model);
    if (entry !== undefined && !seen.has(entry.model)) {
      seen.add(entry.model);
      entries.push(entry);
    }
  }
  return entries;
}

/**
 * The voice an entry speaks with. A Gemini entry takes the user's pick when it is a Gemini voice,
 * else Kore. A vendor with its own voice list takes the pick when it is on that list, else the
 * entry's default (OpenRouter needs a voice). Anything else is empty, and a voice name another
 * vendor owns is never sent.
 */
export function speechVoiceForEntry(entry: AudioSpeechChainEntry, picked: string): string {
  const voice = picked.trim();
  if (entry.voiceCatalog !== undefined) {
    return resolveTtsVoice(entry.voiceCatalog, voice.length === 0 ? null : voice) ?? '';
  }
  const own = entry.vendorVoices?.find((name) => name.toLowerCase() === voice.toLowerCase());
  return own ?? entry.defaultVoice ?? '';
}

/**
 * The voice stored for a request that names ONE vendor: the pick when that model has it, else the
 * vendor's default, so a model-written word like "calm" never reaches a vendor. Null: the vendor's
 * default speaks and we do not name it here.
 */
export function vendorVoiceFor(
  provider: string,
  model: string,
  picked: string | null,
): string | null {
  const connector = AUDIO_PROVIDER_CONNECTORS.get(provider);
  if (connector === undefined) {
    return null;
  }
  const shared = resolveTtsVoice(connector, picked);
  if (shared !== undefined) {
    return shared;
  }
  const entry = speechEntryOfModel(model);
  return entry?.provider === provider ? speechVoiceForEntry(entry, picked ?? '') || null : null;
}

/** The voice that really spoke: the one sent, else the vendor's default when it is known. */
export function answeredVoiceOf(provider: string, sent: string): string | null {
  if (sent.length > 0) {
    return sent;
  }
  return provider === AUDIO_PROVIDER_XAI ? XAI_SPEECH_DEFAULT_VOICE : null;
}

/** The list as chat-service reads it: connector name, model id, the call timeout, the hold ceiling. */
export function speechChainWire(
  chain: readonly AudioSpeechChainEntry[],
  timeoutMs: number,
): AudioSpeechChainWire[] {
  return chain.flatMap((entry) => {
    const provider = AUDIO_PROVIDER_CONNECTORS.get(entry.provider);
    return provider === undefined
      ? []
      : [
          {
            provider,
            modelAlias: entry.model,
            timeoutMs,
            maxTokens: AUDIO_SPEECH_CHAIN_WIRE_MAX_TOKENS,
          },
        ];
  });
}

/** What the adapter really sends: OpenRouter swaps a voice the model lacks for the model's default. */
export function sentVoiceOf(input: { provider: string; model: string; voice: string }): string {
  return input.provider === AUDIO_PROVIDER_OPENROUTER
    ? openRouterVoiceFor(input.model, input.voice)
    : input.voice;
}
