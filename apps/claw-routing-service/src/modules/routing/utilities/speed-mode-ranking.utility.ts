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
