import 'server-only';

import { cache } from 'react';

import { DEEP_RESEARCH_PUBLIC_PAGE_LAUNCHED } from '@/constants/deep-research-marketing.constants';
import { fetchPublicPricingCatalog } from '@/lib/pricing/public-pricing-api';
import type { DeepResearchPlanFacts } from '@/types/deep-research-marketing.types';
import { buildDeepResearchPlanFacts } from '@/utilities/deep-research-plan-facts.utility';

/**
 * The live Deep research facts of the plan catalogue, once per request. Null = not launched (the
 * catalogue omits the fields, or cannot be read): the page, the teasers and the pricing line then
 * do not exist for the visitor.
 */
export const getDeepResearchPlanFacts = cache(async (): Promise<DeepResearchPlanFacts | null> =>
  buildDeepResearchPlanFacts(await fetchPublicPricingCatalog()),
);

/**
 * True only when BOTH launch keys are on: the code key (the registry lists the page) and the live
 * public setting (the catalogue carries the Deep research fields). Failing closed on either keeps
 * an unreleased feature out of the route, the teasers, the sitemap and the pricing page.
 */
export async function isDeepResearchPubliclyLaunched(): Promise<boolean> {
  return DEEP_RESEARCH_PUBLIC_PAGE_LAUNCHED && (await getDeepResearchPlanFacts()) !== null;
}
