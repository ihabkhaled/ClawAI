import type { Locale } from '@/enums/locale.enum';
import type { DeepResearchMarketingItem } from '@/types/deep-research-marketing-content.types';

/** One plan's Deep research allowance, as the live plan catalogue states it. */
export type DeepResearchPlanFact = {
  slug: string;
  name: string;
  /** Runs per month. null = no monthly limit, 0 = not included. */
  jobsPerMonth: number | null;
  /** What one included job may spend (micro-USD), when the catalogue carries it. */
  maxCostMicroUsdPerJob: number | null;
};

/** What the catalogue says about Deep research. Null as a whole = not launched, say nothing. */
export type DeepResearchPlanFacts = {
  plans: readonly DeepResearchPlanFact[];
  /** Price of one run above the allowance, in micro-USD, when the catalogue carries it. */
  overagePriceMicroUsd: number | null;
};

export type DeepResearchTeaserProps = {
  locale: Locale;
  /** The pricing page also draws one live allowance line under the teaser. */
  showPlanLine?: boolean;
};

export type DeepResearchPlanLimitsProps = {
  facts: DeepResearchPlanFacts | null;
  locale: Locale;
};

export type DeepResearchReportOutlineProps = {
  label: string;
  items: readonly DeepResearchMarketingItem[];
};
