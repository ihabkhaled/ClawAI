import { type DeepResearchPriceLineKey } from '@claw/shared-types';

/** One option the released search can run. */
export type DeepResearchOptionSpec = {
  key: Exclude<DeepResearchPriceLineKey, DeepResearchPriceLineKey.BASE>;
  plannedUnits: number;
};

export type DeepResearchLimitInput = {
  range: { minMicroUsd: number; maxMicroUsd: number };
  creditAvailableMicroUsd: bigint;
  chargedTodayMicroUsd: bigint;
  dailyChargeCapMicroUsd: bigint;
};
