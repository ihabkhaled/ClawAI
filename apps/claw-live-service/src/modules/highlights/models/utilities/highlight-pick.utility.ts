import type { HighlightModelRef } from '@claw/shared-types';

import { HIGHLIGHT_GENERATION_PROVIDER_PREFIXES } from '../constants/highlight-models.constants';

/** A JSON pair, never `provider/model`: a model id may contain a slash. */
export function highlightPickKey(pick: HighlightModelRef): string {
  return JSON.stringify([pick.provider, pick.model]);
}

export function isHighlightGenerationProvider(provider: string): boolean {
  return HIGHLIGHT_GENERATION_PROVIDER_PREFIXES.some((prefix) => provider.startsWith(prefix));
}
