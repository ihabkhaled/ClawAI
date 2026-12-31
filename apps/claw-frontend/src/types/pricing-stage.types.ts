/** The words of the testing and tuning phase notice, in one language. */
export type PricingStageTranslation = {
  title: string;
  body: string;
  notFreeTrial: string;
  commitments: string;
  suggest: string;
  suggestLink: string;
};

/** The words of the Deep research cancel and full-price rule, in one language. */
export type DeepResearchRuleTranslation = {
  title: string;
  /** The amounts one job may cost, filled from the admin settings. */
  price: string;
  /** The Deep research prices are in a trial phase. */
  trialPrices: string;
  /** A cancel when the full price is never charged. */
  cancel: string;
  cancelUpToFullPrice: string;
  cancelAlwaysFull: string;
  jobPrice: string;
  neverRan: string;
  upToFullPrice: string;
  alwaysExact: string;
  alwaysFull: string;
  goodResult: string;
  delivered: string;
  todayTitle: string;
  today: string;
};

/** The shares auth-service publishes once the price rule they belong to is in force. */
export type DeepResearchPublicRule = {
  goodResultBps: number;
  fullPriceBps: number;
  deliveredBps: number;
  /** Absent from an older auth-service: the sentences that need them are then left out. */
  limitMinMicroUsd?: number;
  limitMaxMicroUsd?: number;
  optionsPriced?: boolean;
  trialPrices?: boolean;
};

export type PricingStage = {
  notice: boolean;
  deepResearchRule: DeepResearchPublicRule | null;
};

export type DeepResearchPriceRulesProps = {
  rule: DeepResearchPublicRule | null;
  className?: string;
};

export type PricingStageNoticeProps = {
  className?: string;
};
