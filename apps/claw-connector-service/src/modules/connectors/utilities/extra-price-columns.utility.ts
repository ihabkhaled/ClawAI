import { type ModelUsageMetadata } from '../types/connectors.types';
import { type ExtraPriceColumns } from '../types/model-price-columns.types';

/**
 * The price columns beyond input, cached input and output, for one upsert. A listing that can
 * publish them writes every one (null clears a price it withdrew); an adapter that never reports
 * them leaves the stored columns alone.
 */
export function extraPriceColumns(usage: ModelUsageMetadata | undefined): ExtraPriceColumns {
  return {
    audioInputUsdPerMillion: usage?.audioInputUsdPerMillion,
    cachedAudioInputUsdPerMillion: usage?.cachedAudioInputUsdPerMillion,
    imageOutputUsdPerMillion: usage?.imageOutputUsdPerMillion,
    longContextThresholdTokens: usage?.longContextThresholdTokens,
    longContextInputUsdPerMillion: usage?.longContextInputUsdPerMillion,
    longContextCachedInputUsdPerMillion: usage?.longContextCachedInputUsdPerMillion,
    longContextOutputUsdPerMillion: usage?.longContextOutputUsdPerMillion,
  };
}
