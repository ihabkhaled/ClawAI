import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import { PlatformConnectionsOverviewPage } from '@/components/marketing/platform-connections/platform-connections-overview-page';
import {
  PLATFORM_CONNECTIONS_PUBLIC_PAGE_LAUNCHED,
  PLATFORM_CONNECTIONS_SLUG,
} from '@/constants/platform-connections-marketing.constants';
import { buildRequestPublicPageMetadata } from '@/lib/seo/public-page-metadata';

export async function generateMetadata(): Promise<Metadata> {
  // Not launched: the route answers 404, so it carries no title, canonical or alternates at all.
  if (!PLATFORM_CONNECTIONS_PUBLIC_PAGE_LAUNCHED) {
    return { robots: { index: false, follow: false } };
  }
  return buildRequestPublicPageMetadata(PLATFORM_CONNECTIONS_SLUG);
}

export default async function PlatformConnectionsMarketingPage(): Promise<React.ReactElement> {
  if (!PLATFORM_CONNECTIONS_PUBLIC_PAGE_LAUNCHED) {
    notFound();
  }
  return PlatformConnectionsOverviewPage();
}
