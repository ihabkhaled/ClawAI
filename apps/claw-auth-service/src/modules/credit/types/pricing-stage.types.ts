/**
 * The two shares of the Deep research price rule a person must read before paying. Public: never add the
 * service margin, a vendor cost or the success line here.
 */
export interface DeepResearchPublicRule {
  /** From this share of an option's price used, the option counts as a good result. Basis points. */
  goodResultBps: number;
  /** Above this share of an option's price used, a finished report charges its full price. Basis points. */
  fullPriceBps: number;
}

/** What the public pages and the plan screens say about prices. */
export interface PricingStageView {
  notice: boolean;
  /** Null until the Deep research price rule that these shares belong to is in force. */
  deepResearchRule: DeepResearchPublicRule | null;
}
