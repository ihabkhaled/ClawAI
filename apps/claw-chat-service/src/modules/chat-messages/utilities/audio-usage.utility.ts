import type { AudioUsage } from '../types/audio-usage.types';

/** The audio counts a usage carries, each only when the provider reported it (absent is not zero). */
export function audioUsageOf(usage: AudioUsage): AudioUsage {
  return {
    ...(usage.audioPromptTokens === undefined
      ? {}
      : { audioPromptTokens: usage.audioPromptTokens }),
    ...(usage.cachedAudioPromptTokens === undefined
      ? {}
      : { cachedAudioPromptTokens: usage.cachedAudioPromptTokens }),
  };
}
