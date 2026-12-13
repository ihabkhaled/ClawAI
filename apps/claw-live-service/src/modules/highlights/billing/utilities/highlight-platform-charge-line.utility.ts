import { HIGHLIGHT_WHOLE_CALL_SHARE } from '../constants/highlight-platform-estimate.constants';
import type {
  HighlightPlatformCallQuote,
  HighlightPlatformChargeLine,
  HighlightPlatformShare,
} from '../types/highlight-platform-estimate.types';

function ceilShare(amount: bigint, share: HighlightPlatformShare): bigint {
  return (amount * share.numerator + share.denominator - 1n) / share.denominator;
}

/**
 * The charge line of one step: the same `perCallMicroUsd` and `highCalls` the estimate multiplies, so
 * the cap of a step is exactly its estimate line (at the share). Integer arithmetic only.
 */
export function highlightPlatformChargeLine(
  step: HighlightPlatformCallQuote,
  share: HighlightPlatformShare = HIGHLIGHT_WHOLE_CALL_SHARE,
): HighlightPlatformChargeLine {
  return {
    perCallMicroUsd: step.perCallMicroUsd,
    reserveMicroUsd: ceilShare(step.perCallMicroUsd, share),
    capMicroUsd: ceilShare(step.perCallMicroUsd * BigInt(step.highCalls), share),
    share,
  };
}

/**
 * What a usable call is charged: the provider's reported cost, never above one call's quoted maximum,
 * at the user's share (rounded down), and never above what the call reserved. An unknown cost, a cost
 * of zero or a call that is not usable is charged nothing: the platform's cost.
 */
export function highlightPlatformDueMicroUsd(
  line: HighlightPlatformChargeLine,
  costMicroUsd: bigint | null,
  isUsable: boolean,
): bigint {
  if (!isUsable || costMicroUsd === null || costMicroUsd <= 0n) return 0n;
  const capped = costMicroUsd < line.perCallMicroUsd ? costMicroUsd : line.perCallMicroUsd;
  const due = (capped * line.share.numerator) / line.share.denominator;
  return due < line.reserveMicroUsd ? due : line.reserveMicroUsd;
}
