import type { Metadata } from 'next';

import { DeepResearchOverviewPage } from '@/components/marketing/deep-research/deep-research-overview-page';
import { DEEP_RESEARCH_SLUG } from '@/constants/deep-research-marketing.constants';
import { isDeepResearchPubliclyLaunched } from '@/lib/deep-research/deep-research-launch';
import { buildRequestPublicPageMetadata } from '@/lib/seo/public-page-metadata';

export async function generateMetadata(): Promise<Metadata> {
  // Not launched: the route answers 404, so it carries no title, canonical or alternates at all.
  if (!(await isDeepResearchPubliclyLaunched())) {
    return { robots: { index: false, follow: false } };
  }
  return buildRequestPublicPageMetadata(DEEP_RESEARCH_SLUG);
}

export default async function DeepResearchMarketingPage(): Promise<React.ReactElement> {
  return DeepResearchOverviewPage();
}
