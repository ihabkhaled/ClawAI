import { CostClass } from '../../../generated/prisma';
import {
  AGGREGATOR_CHEAP_BELOW_RATE_MICRO_USD,
  AGGREGATOR_PREMIUM_BELOW_RATE_MICRO_USD,
  AGGREGATOR_STANDARD_BELOW_RATE_MICRO_USD,
} from '../constants/model-cost-seed-aggregators.constants';
import { type AccessClassEdges } from '../types/access-class.types';
import { type AggregatorCostRow, type ModelCostSeedEntry } from '../types/model-cost-seed.types';

/**
 * Cost class by the dearer of the two rates: both 0 FREE, then CHEAP, STANDARD, PREMIUM and ULTRA by the lines
 * in `edges`. A live first price passes the registry lines (ADR-344); the frozen lines below classify seed data.
 */
export function costClassForRates(
  inputPerMillionMicroUsd: number,
  outputPerMillionMicroUsd: number,
  edges: AccessClassEdges['tokens'] = {
    standardFrom: AGGREGATOR_CHEAP_BELOW_RATE_MICRO_USD,
    premiumFrom: AGGREGATOR_STANDARD_BELOW_RATE_MICRO_USD,
    ultraFrom: AGGREGATOR_PREMIUM_BELOW_RATE_MICRO_USD,
  },
): CostClass {
  const dearestRate = Math.max(inputPerMillionMicroUsd, outputPerMillionMicroUsd);
  if (dearestRate === 0) {
    return CostClass.FREE;
  }
  if (dearestRate < edges.standardFrom) {
    return CostClass.CHEAP;
  }
  if (dearestRate < edges.premiumFrom) {
    return CostClass.STANDARD;
  }
  return dearestRate < edges.ultraFrom ? CostClass.PREMIUM : CostClass.ULTRA;
}

export function buildAggregatorCostSeedEntries(
  rows: readonly AggregatorCostRow[],
): readonly ModelCostSeedEntry[] {
  return rows.map(([provider, modelKey, input, output, cachedInput, cacheWrite]) =>
    Object.freeze({
      provider,
      modelKey,
      inputPerMillionMicroUsd: input,
      outputPerMillionMicroUsd: output,
      cachedInputPerMillionMicroUsd: cachedInput,
      cacheWritePerMillionMicroUsd: cacheWrite,
      reasoningPerMillionMicroUsd: null,
      costClass: costClassForRates(input, output),
    }),
  );
}
