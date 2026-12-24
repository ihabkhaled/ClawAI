import { trimTrailingSlashes } from '../../../common/utilities/trailing-slash.utility';
import { OPENROUTER_DEFAULT_BASE_URL } from '../constants/openrouter-speech.constants';
import type { AudioProviderConfig } from '../types/audio-generation.types';

export function nonEmpty(text: string | undefined): string | undefined {
  const trimmed = text?.trim() ?? '';
  return trimmed.length === 0 ? undefined : trimmed;
}

export function openRouterBase(config: AudioProviderConfig): string {
  const base = trimTrailingSlashes(config.baseUrl);
  return base.length === 0 ? OPENROUTER_DEFAULT_BASE_URL : base;
}
