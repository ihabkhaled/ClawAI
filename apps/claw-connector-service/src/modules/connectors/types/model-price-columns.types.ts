import { type ModelUsageMetadata } from './connectors.types';

export type ExtraPriceColumns = Pick<
  ModelUsageMetadata,
  | 'audioInputUsdPerMillion'
  | 'cachedAudioInputUsdPerMillion'
  | 'imageOutputUsdPerMillion'
  | 'longContextThresholdTokens'
  | 'longContextInputUsdPerMillion'
  | 'longContextCachedInputUsdPerMillion'
  | 'longContextOutputUsdPerMillion'
>;
