import {
  type DeepResearchJobEnd,
  type DeepResearchLineOutcome,
  type DeepResearchPriceLineKind,
} from '../enums/deep-research-price-policy.enum';

/** The settings, or the values frozen on a job, before anyone has checked them. */
export type DeepResearchRawPriceTerms = {
  grossMarginBps: unknown;
  optionGoodResultBps: unknown;
  optionFullPriceBps: unknown;
};

/** Checked terms. Build them only with `toDeepResearchPriceTerms`; every formula relies on its ranges. */
export type DeepResearchPriceTerms = {
  /** Share of the price kept as service margin, 1 to 9999. */
  grossMarginBps: number;
  /** From this share of its price an option counts as a good result. It never changes an amount. */
  optionGoodResultBps: number;
  /** Above this share of its price the job itself, or an option, pays its full price. */
  optionFullPriceBps: number;
};

/** One part of the price the user confirmed, with what it cost the platform. */
export type DeepResearchPriceLine = {
  key: string;
  kind: DeepResearchPriceLineKind;
  priceMicroUsd: bigint;
  /** Billable cost only: no duplicate, failed, unknown or retried-by-our-fault call. */
  usedCostMicroUsd: bigint;
  /** At least one call of this line really ran, or it was answered from cache. */
  ran: boolean;
  /** Too few answers arrived, which is our failure: the line pays what it used, never its whole price for passing the full-price line. */
  failedOnUs: boolean;
};

export type DeepResearchJobPriceInput = {
  budgetMicroUsd: bigint;
  terms: DeepResearchPriceTerms;
  end: DeepResearchJobEnd;
  lines: readonly DeepResearchPriceLine[];
};

export type DeepResearchPricedLine = {
  key: string;
  outcome: DeepResearchLineOutcome;
  chargedMicroUsd: bigint;
  /** Always false for the base line. */
  goodResult: boolean;
};

export type DeepResearchJobPrice = {
  chargedMicroUsd: bigint;
  refundMicroUsd: bigint;
  /** Cost past the lines' own caps. The platform carries it; above 0 means a cap was passed, so alert. */
  overrunCostMicroUsd: bigint;
  lines: DeepResearchPricedLine[];
};
