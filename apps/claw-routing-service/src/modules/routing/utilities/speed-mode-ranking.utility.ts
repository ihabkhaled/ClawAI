import { ModalityFit } from '../../../common/enums/modality-fit.enum';
import { RoutingMode } from '../../../generated/prisma';
import { MODALITY_FIT_RANK } from '../constants/modality-fit.constants';
import type { PricedCandidate, SpeedMode } from '../types/speed-mode.types';
import type { FallbackEntry } from '../types/routing.types';

/** No fit recorded ranks as DIRECT: the turn asked for nothing of it. */
function fitRank(fit: ModalityFit | undefined): number {
  return MODALITY_FIT_RANK[fit ?? ModalityFit.DIRECT];
}

/**
 * The last tie-break: provider then model id, so equal prices keep one order.
 * A plain `<` rather than `localeCompare`, whose result depends on the runtime's
 * collation.
 */
export function compareIds(a: FallbackEntry, b: FallbackEntry): number {
  if (a.model !== b.model) {
    return a.model < b.model ? -1 : 1;
  }
  return Number(a.provider > b.provider) - Number(a.provider < b.provider);
}

/**
 * Modality fit first (DIRECT, TRANSFORMED, DEGRADED), then price — cheapest
 * first for LOW_LATENCY, dearest first for HIGH_REASONING — then the model
 * id, so two runs over the same candidates always agree.
 */
export function compareCandidates(a: PricedCandidate, b: PricedCandidate, mode: SpeedMode): number {
  const fitOrder = fitRank(a.modalityFit) - fitRank(b.modalityFit);
  if (fitOrder !== 0) {
    return fitOrder;
  }
  const priceOrder =
    mode === RoutingMode.LOW_LATENCY
      ? a.outputPerMillionMicroUsd - b.outputPerMillionMicroUsd
      : b.outputPerMillionMicroUsd - a.outputPerMillionMicroUsd;
  return priceOrder === 0 ? compareIds(a.entry, b.entry) : priceOrder;
}

/**
 * Spreads the ranked candidates across providers, keeping the first entry
 * first: after it, each step takes the earliest remaining entry whose
 * provider differs from the one just taken, and only when no remaining entry
 * differs does it take the earliest remaining entry as it is. The rank decides
 * who is asked first; this decides who is asked next, because a fallback on
 * the provider that just failed tends to fail with it (one outage or one
 * exhausted key takes both), so an alternating list reaches a working
 * provider one attempt sooner. The order inside each provider, and the price
 * and modality-fit order the caller worked out, are untouched; the input array
 * is never mutated, and an empty or single-entry list is returned as a copy.
 */
export function interleaveProviders(entries: ReadonlyArray<FallbackEntry>): FallbackEntry[] {
  const remaining = [...entries];
  const ordered: FallbackEntry[] = [];
  const first = remaining.shift();
  if (first !== undefined) {
    ordered.push(first);
  }
  while (remaining.length > 0) {
    const lastProvider = ordered.at(-1)?.provider;
    const different = remaining.findIndex((entry) => entry.provider !== lastProvider);
    const [next] = remaining.splice(different === -1 ? 0 : different, 1);
    if (next === undefined) {
      break;
    }
    ordered.push(next);
  }
  return ordered;
}
