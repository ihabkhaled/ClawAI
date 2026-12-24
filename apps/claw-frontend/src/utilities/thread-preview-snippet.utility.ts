// Builds the "lastProvider · lastModel" preview line rendered under the
// thread title in the chat thread list. Returns `null` when the thread has
// never received an assistant message (no model recorded). Kept in a utility
// (not the component file) so the lint rule against standalone functions in
// TSX files stays clean, and so other surfaces that show thread cards (e.g.
// global search results) can reuse the same formatting.
import type { TranslateFunction } from '@/types/i18n.types';
import { internalProviderLabel, isInternalProvider } from '@/utilities/message-model-label.utility';

export function buildThreadPreviewSnippet(
  provider: string | null,
  model: string | null,
  t: TranslateFunction,
): string | null {
  if (model === null) {
    return null;
  }
  // A reply the platform wrote itself ("CLAW · file-turn") shows the reader's word, not the stored codes.
  if (isInternalProvider(provider)) {
    return internalProviderLabel(provider, t);
  }
  if (provider === null) {
    return model;
  }
  return `${provider} · ${model}`;
}
