import type { HighlightModelRate } from '../../contracts/types/highlight-pricing.types';
import { HIGHLIGHT_CHAT_MAYBE_BILLED_CODES } from '../constants/highlight-models.constants';
import { HighlightChatOutcomeKind } from '../enums/highlight-chat-outcome-kind.enum';
import type { HighlightChatOutcome } from '../types/highlight-models.types';
import { highlightProviderCostMicroUsd } from './highlight-provider-cost.utility';

/**
 * What the platform paid for one platform-paid pick call. chat names no cost, so the reported tokens
 * are priced here. 0 for a call that was refused or never sent; null (counted at the fixed figure)
 * when it cannot be known, a 200 that does not confirm the platform paid included.
 */
export function highlightPlatformPickCostMicroUsd(
  rate: HighlightModelRate,
  outcome: HighlightChatOutcome,
): bigint | null {
  if (outcome.kind === HighlightChatOutcomeKind.OK) {
    return outcome.answer.platformPaid ? highlightProviderCostMicroUsd(rate, outcome.answer) : null;
  }
  if (outcome.kind === HighlightChatOutcomeKind.REJECTED) {
    return HIGHLIGHT_CHAT_MAYBE_BILLED_CODES.includes(outcome.code ?? '') ? null : 0n;
  }
  return outcome.kind === HighlightChatOutcomeKind.UNKNOWN ? null : 0n;
}
