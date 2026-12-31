/**
 * The shares of the Deep research price rule a person must read before paying. Public: never add the
 * service margin or a vendor cost here.
 */
export interface DeepResearchPublicRule {
  /** From this share of an option's price used, the option counts as a good result. Basis points. */
  goodResultBps: number;
  /** Above this share of an option's price used, a finished report charges its full price. Basis points. */
  fullPriceBps: number;
  /** A finished report that delivered more than this share of its planned work is not refunded. Basis points. */
  deliveredBps: number;
  /** The smallest and largest amount one job may be allowed to cost: the admin's price settings. */
  limitMinMicroUsd: number;
  limitMaxMicroUsd: number;
  /** True when an admin has priced at least one option. */
  optionsPriced: boolean;
  /** `auth.deepResearchPricePhase` is TRIAL: these prices are not final. */
  trialPrices: boolean;
}

/** What the public pages and the plan screens say about prices. */
export interface PricingStageView {
  notice: boolean;
  /** Null until the Deep research price rule that these shares belong to is in force. */
  deepResearchRule: DeepResearchPublicRule | null;
}
