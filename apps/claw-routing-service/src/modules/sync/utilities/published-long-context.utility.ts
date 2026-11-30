import { type PublishedLongContextPrices } from '../../router-models/types/model-cost.types';
import { type UpstreamModelSnapshot } from '../types/sync.types';

/** The snapshot's long-prompt tier in the shape the price book takes, or undefined for none. */
export function toPublishedLongContext(
  tier: UpstreamModelSnapshot['longContextPrices'],
): PublishedLongContextPrices | undefined {
  return tier === undefined
    ? undefined
    : {
        thresholdTokens: tier.thresholdTokens,
        inputPerMillionMicroUsd: tier.inputCostPerMTokMicroUsd,
        cachedInputPerMillionMicroUsd: tier.cachedInputCostPerMTokMicroUsd,
        outputPerMillionMicroUsd: tier.outputCostPerMTokMicroUsd,
      };
}
