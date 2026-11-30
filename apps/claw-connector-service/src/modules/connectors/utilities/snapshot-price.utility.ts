import { type PricedModelRow, type SnapshotPriceFields } from '../types/connectors.types';
import { type PublishedLongContextPrices } from '../types/provider-api.types';
import { usdPerMillionToMicroUsd } from './usd-per-token-price.utility';

/** The stored long-prompt tier, or undefined for a row without one. */
function snapshotLongContext(row: PricedModelRow): PublishedLongContextPrices | undefined {
  if (row.longContextThresholdTokens === null) {
    return undefined;
  }
  const input = usdPerMillionToMicroUsd(row.longContextInputUsdPerMillion);
  const cached = usdPerMillionToMicroUsd(row.longContextCachedInputUsdPerMillion);
  const output = usdPerMillionToMicroUsd(row.longContextOutputUsdPerMillion);
  return {
    thresholdTokens: row.longContextThresholdTokens,
    ...(input === undefined ? {} : { inputCostPerMTokMicroUsd: input }),
    ...(cached === undefined ? {} : { cachedInputCostPerMTokMicroUsd: cached }),
    ...(output === undefined ? {} : { outputCostPerMTokMicroUsd: output }),
  };
}

/** Snapshot price fields for one stored model row; unpublished prices are left out. */
export function publishedSnapshotPrices(row: PricedModelRow): SnapshotPriceFields {
  const input = usdPerMillionToMicroUsd(row.inputUsdPerMillion);
  const output = usdPerMillionToMicroUsd(row.outputUsdPerMillion);
  const cached = usdPerMillionToMicroUsd(row.cachedInputUsdPerMillion);
  const audio = usdPerMillionToMicroUsd(row.audioInputUsdPerMillion);
  const cachedAudio = usdPerMillionToMicroUsd(row.cachedAudioInputUsdPerMillion);
  const imageOutput = usdPerMillionToMicroUsd(row.imageOutputUsdPerMillion);
  const tier = snapshotLongContext(row);
  return {
    ...(input === undefined ? {} : { inputCostPerMTokMicroUsd: input }),
    ...(output === undefined ? {} : { outputCostPerMTokMicroUsd: output }),
    ...(cached === undefined ? {} : { cachedInputCostPerMTokMicroUsd: cached }),
    ...(audio === undefined ? {} : { audioInputCostPerMTokMicroUsd: audio }),
    ...(cachedAudio === undefined ? {} : { cachedAudioInputCostPerMTokMicroUsd: cachedAudio }),
    ...(imageOutput === undefined ? {} : { imageOutputCostPerMTokMicroUsd: imageOutput }),
    ...(tier === undefined ? {} : { longContextPrices: tier }),
  };
}
