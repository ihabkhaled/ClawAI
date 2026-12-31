import { PRISMA_TO_SHARED_COST_CLASS } from '../constants/model-cost.constants';
import type { AccessClassEdges } from '../types/access-class.types';
import type { ModelCostSnapshot } from '../types/model-cost.types';
import { readAccessClassEdges } from './access-class-edges.utility';
import { costClassForRates } from './aggregator-cost-seed.utility';

/**
 * The cost mark the model picker SHOWS, from the model's own published price. Display only: the
 * plan gates keep reading `costClass`, which a person or a seed set and which can disagree with the
 * price (GPT 6.3 Astra Healthcare "Mid" beside GPT 6.3 Astra "Top" at the same rates, 2026-12-30).
 *
 * null = no mark: nobody priced the model, or the rates are another model's stand-in.
 * A media model is priced per unit, so its token rates say nothing and its stored class stays.
 */
export function shownPriceBand(
  snapshot: ModelCostSnapshot,
  edges: AccessClassEdges = readAccessClassEdges(),
): string | null {
  if (!snapshot.isPriced || snapshot.isFallbackRate) {
    return null;
  }
  const perUnit = [
    snapshot.imagePerUnitMicroUsd,
    snapshot.audioPerUnitMicroUsd,
    snapshot.videoPerUnitMicroUsd,
    snapshot.ttsPerCharacterMicroUsd,
  ].some((rate) => (rate ?? 0) > 0);
  const input = snapshot.inputPerMillionMicroUsd;
  const output = snapshot.outputPerMillionMicroUsd;
  return perUnit || input === null || output === null
    ? snapshot.costClass
    : PRISMA_TO_SHARED_COST_CLASS[costClassForRates(input, output, edges.tokens)];
}
