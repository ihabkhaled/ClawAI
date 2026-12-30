import type { DeepResearchPriceTerms } from './deep-research-price-policy.types';

/** The admin numbers a new paid Deep research job freezes: the checked price terms and the success line. */
export type DeepResearchPriceRule = DeepResearchPriceTerms & {
  successCoverageBps: number;
};
