import { resolveTtsVoice, ttsVoiceProvider } from '@claw/shared-constants';

import { SpeechProvider } from '../../../common/enums';
import {
  LOCAL_TTS_VOICE,
  XAI_SPEECH_DEFAULT_VOICE,
  XAI_SPEECH_VOICES,
} from '../constants/speech.constants';
import type { SpeechCandidate } from '../types/speech.types';

/**
 * The voices "Read aloud" walks. The admin's own TTS_VOICE rows decide whenever they hold anything
 * but OpenAI models: those rows are the admin's order and are never touched. An empty list, or one
 * that holds only OpenAI models (which close on 2027-01-06), gets the default chain behind it, so
 * the walk always ends on a voice that keeps working. A repeated provider and model is kept once.
 */
export function composeSpeechCandidates(
  admin: readonly SpeechCandidate[],
  chain: readonly SpeechCandidate[],
): SpeechCandidate[] {
  const decides = admin.some((candidate) => candidate.provider !== SpeechProvider.OPENAI);
  const seen = new Set<string>();
  return (decides ? [...admin] : [...admin, ...chain]).filter((candidate) => {
    const key = `${candidate.provider}:${candidate.model}`;
    if (seen.has(key)) {
      return false;
    }
    seen.add(key);
    return true;
  });
}

/**
 * A user who picked a voice keeps hearing it: the provider that owns that voice goes first, the
 * rest keep their order. No pick, or a voice no listed provider owns, changes nothing.
 */
export function preferVoiceOwner(
  candidates: readonly SpeechCandidate[],
  voice: string | null,
): SpeechCandidate[] {
  const owner = voice === null ? null : ttsVoiceProvider(voice);
  if (owner === null) {
    return [...candidates];
  }
  return [
    ...candidates.filter((candidate) => candidate.provider === owner),
    ...candidates.filter((candidate) => candidate.provider !== owner),
  ];
}

/**
 * The voice this candidate reads with: the user's when it is one of this provider's voices, else
 * this provider's default (a Gemini voice never reaches OpenAI, and the other way round). xAI takes
 * its own names only; an OpenRouter model takes none (its default voice speaks).
 */
export function speechVoiceFor(candidate: SpeechCandidate, preferred: string | null): string {
  if (candidate.provider === SpeechProvider.LOCAL) {
    return LOCAL_TTS_VOICE;
  }
  if (candidate.provider === SpeechProvider.OPENROUTER) {
    return '';
  }
  if (candidate.provider === SpeechProvider.GROK) {
    const own = XAI_SPEECH_VOICES.find((name) => name === preferred?.toLowerCase());
    return own ?? XAI_SPEECH_DEFAULT_VOICE;
  }
  return resolveTtsVoice(candidate.provider, preferred) ?? '';
}
