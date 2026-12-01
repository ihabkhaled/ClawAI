import type { ClaimSentenceRef } from '../types/validation.types';

/** One sentence of one source, as a map key. A sentence holds no line break. */
export function claimSentenceKey({ itemId, text }: ClaimSentenceRef): string {
  return `${itemId}\n${text}`;
}
