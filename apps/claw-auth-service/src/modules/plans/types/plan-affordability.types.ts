export type ModelTokenPrice = {
  provider: string;
  model: string;
  costClass: string;
  inputPerMillionMicroUsd: number;
  outputPerMillionMicroUsd: number;
};

export type AffordabilityRule = {
  tokens: number;
  inputShareBps: number;
  periodDays: number;
};

export type AffordabilityPlanFacts = {
  /** Model credit of one month in micro-USD; for a plan with none, its provider cost ceiling. null = no limit. */
  monthlyBudgetMicroUsd: number | null;
  isTopPlan: boolean;
  show: readonly string[];
  hide: readonly string[];
};

export type HiddenPlanModel = {
  provider: string;
  model: string;
  costClass: string;
  /** How many tokens the period budget buys; null when an administrator hid the model. */
  affordableTokens: number | null;
};

export type PlanAffordabilityView = {
  planId: string;
  name: string;
  slug: string;
  monthlyBudgetMicroUsd: number | null;
  isTopPlan: boolean;
  show: string[];
  hide: string[];
  hidden: HiddenPlanModel[];
};

export type AffordabilityPreview = AffordabilityRule & {
  enabled: boolean;
  /** False when the price list could not be read: nothing is hidden then. */
  pricesAvailable: boolean;
  plans: PlanAffordabilityView[];
};
