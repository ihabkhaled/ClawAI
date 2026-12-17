import type { Metadata } from 'next';

import { ReadingTheWebPage } from '@/components/marketing/deep-research/reading-the-web-page';
import { READING_THE_WEB_SLUG } from '@/constants/deep-research-marketing.constants';
import { buildRequestPublicPageMetadata } from '@/lib/seo/public-page-metadata';

export async function generateMetadata(): Promise<Metadata> {
  return buildRequestPublicPageMetadata(READING_THE_WEB_SLUG);
}

export default async function HowWeReadTheWebPage(): Promise<React.ReactElement> {
  return ReadingTheWebPage();
}
