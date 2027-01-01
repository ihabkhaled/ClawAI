import { BigNumber } from '@prisma/orm-postgres/runtime';

import { type ModelUsageMetadata } from '../types/connectors.types';
import { type ExtraPriceColumns } from '../types/model-price-columns.types';

/**
 * The price columns beyond input, cached input and output, for one upsert. A listing that can
 * publish them writes every one (null clears a price it withdrew); an adapter that never reports
 * them leaves the stored columns alone.
 */
export function extraPriceColumns(usage: ModelUsageMetadata | undefined): ExtraPriceColumns {
  return {
    audioInputUsdPerMillion: toPriceColumn(usage?.audioInputUsdPerMillion),
    cachedAudioInputUsdPerMillion: toPriceColumn(usage?.cachedAudioInputUsdPerMillion),
    imageOutputUsdPerMillion: toPriceColumn(usage?.imageOutputUsdPerMillion),
    longContextThresholdTokens: usage?.longContextThresholdTokens,
    longContextInputUsdPerMillion: toPriceColumn(usage?.longContextInputUsdPerMillion),
    longContextCachedInputUsdPerMillion: toPriceColumn(usage?.longContextCachedInputUsdPerMillion),
    longContextOutputUsdPerMillion: toPriceColumn(usage?.longContextOutputUsdPerMillion),
  };
}

/** A listed price as the `Decimal` column takes it: null clears the column, undefined leaves it alone. */
export function toPriceColumn(
  price: number | string | null | undefined,
): BigNumber | null | undefined {
  return price === null || price === undefined ? price : new BigNumber(price);
}
