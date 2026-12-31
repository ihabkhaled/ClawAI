import { type BigNumber } from '@prisma/orm-postgres/runtime';

/** The extra price columns of one ConnectorModel write: undefined leaves a column alone, null clears it. */
export type ExtraPriceColumns = Record<
  | 'audioInputUsdPerMillion'
  | 'cachedAudioInputUsdPerMillion'
  | 'imageOutputUsdPerMillion'
  | 'longContextInputUsdPerMillion'
  | 'longContextCachedInputUsdPerMillion'
  | 'longContextOutputUsdPerMillion',
  BigNumber | null | undefined
> & { longContextThresholdTokens: number | null | undefined };
