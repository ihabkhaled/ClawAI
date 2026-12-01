import type { Metadata } from 'next';

import { HighlightStudioOverviewPage } from '@/components/marketing/highlight-studio/highlight-studio-overview-page';
import { HIGHLIGHT_STUDIO_SLUG } from '@/constants/highlight-studio-marketing.constants';
import { buildRequestPublicPageMetadata } from '@/lib/seo/public-page-metadata';

export async function generateMetadata(): Promise<Metadata> {
  return buildRequestPublicPageMetadata(HIGHLIGHT_STUDIO_SLUG);
}

export default async function HighlightStudioMarketingPage(): Promise<React.ReactElement> {
  return HighlightStudioOverviewPage();
}
