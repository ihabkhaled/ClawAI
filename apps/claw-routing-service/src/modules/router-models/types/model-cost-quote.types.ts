// The price of one request, in both units the platform cares about.
//
// `isPriced: false` means the registry could not price this model. That is NOT
// the same as "free": the caller must fail closed on a limited plan, because an
// unpriced model is unbounded provider spend.
export type ModelCostQuote = {
  weightedTokens: number;
  costMicroUsd: number;
  isPriced: boolean;
};

// One model's cost class as the plan gate sees it. `costClass: null` means no
// price could be resolved, which the gate treats as "not on any class plan".
export type ResolvedCostClass = {
  provider: string;
  model: string;
  costClass: string | null;
  // The mark the picker shows, from the model's own price. Display only; null = no mark.
  priceBand: string | null;
  // Only when the caller sent a price limit: true = dearer than the free plan covers (ADR-162).
  // A yes/no, never the rate, so the rate card stays private (rule 37).
  aboveFreeCap?: boolean;
};

export type ModelTokenPrice = {
  provider: string;
  model: string;
  costClass: string;
  inputPerMillionMicroUsd: number;
  outputPerMillionMicroUsd: number;
};
