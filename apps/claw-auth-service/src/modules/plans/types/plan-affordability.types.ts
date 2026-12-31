export type ModelTokenPrice = {
  provider: string;
  model: string;
  costClass: string;
  /** null = the row names the model but its price could not be read: no budget is known to afford it. */
  inputPerMillionMicroUsd: number | null;
  outputPerMillionMicroUsd: number | null;
};

export type AffordabilityRule = {
  tokens: number;
  inputShareBps: number;
  periodDays: number;
};

export type AffordabilityPlanFacts = {
  /** Model credit of one month in micro-USD; for a plan with none, its provider cost ceiling. null = no limit. */
  monthlyBudgetMicroUsd: number | null;
  /** Unspent credit the user bought, net of open holds. 0 in the per-plan preview. */
  boughtCreditMicroUsd: number;
  /** The classes of a cost-class plan; null in every other access mode, which bought credit never widens. */
  allowedCostClasses: readonly string[] | null;
  isTopPlan: boolean;
  show: readonly string[];
  hide: readonly string[];
};

/** The two model lists of one user's entitlements this rule decides, as `PROVIDER/bare-model` keys. */
export type CreditModelAccess = {
  hiddenModels: string[];
  creditUnlockedModels: string[];
};

export type HiddenPlanModel = {
  provider: string;
  model: string;
  costClass: string;
  /** How many tokens the usable credit buys; null when an administrator hid the model. */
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
  /** False when the price list could not be read: the preview lists nothing, and users get no model. */
  pricesAvailable: boolean;
  plans: PlanAffordabilityView[];
};
