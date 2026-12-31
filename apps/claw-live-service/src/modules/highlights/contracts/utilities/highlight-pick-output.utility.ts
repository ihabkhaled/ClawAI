import type { HighlightModelRef } from '@claw/shared-types';
import { geminiThinkingSetting } from '@claw/shared-utilities';

/**
 * The most output tokens one call to this pick can be billed for: the answer budget and the room chat adds for a
 * model that cannot turn thinking off. The user pays for thinking (ADR-357), so every hold and quote uses this.
 */
export function highlightPickMaxOutputTokens(
  pick: Pick<HighlightModelRef, 'provider' | 'model'>,
  answerTokens: number,
): number {
  return answerTokens + geminiThinkingSetting(pick.provider, pick.model).extraOutputTokens;
}
