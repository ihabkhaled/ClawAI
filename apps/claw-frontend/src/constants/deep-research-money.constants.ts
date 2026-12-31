import { DeepResearchPriceLineKey } from '@claw/shared-types';

export const DEEP_RESEARCH_PRICE_LINE_KEYS: Readonly<Record<DeepResearchPriceLineKey, string>> = {
  [DeepResearchPriceLineKey.BASE]: 'deepResearchJobs.money.lineBase',
  [DeepResearchPriceLineKey.AUDIOVISUAL_VIDEO]: 'deepResearchJobs.money.lineVideo',
  [DeepResearchPriceLineKey.EXTRA_LANGUAGES]: 'deepResearchJobs.money.lineLanguages',
  [DeepResearchPriceLineKey.EXHAUSTIVE_SEARCH]: 'deepResearchJobs.money.lineExhaustive',
  [DeepResearchPriceLineKey.SECOND_REVIEW]: 'deepResearchJobs.money.lineReview',
};
