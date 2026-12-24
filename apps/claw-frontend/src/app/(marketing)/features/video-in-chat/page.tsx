import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import { VideoInChatOverviewPage } from '@/components/marketing/video-in-chat/video-in-chat-overview-page';
import {
  VIDEO_IN_CHAT_PUBLIC_PAGE_LAUNCHED,
  VIDEO_IN_CHAT_SLUG,
} from '@/constants/video-in-chat-marketing.constants';
import { buildRequestPublicPageMetadata } from '@/lib/seo/public-page-metadata';

export async function generateMetadata(): Promise<Metadata> {
  // Not launched: the route answers 404, so it carries no title, canonical or alternates at all.
  if (!VIDEO_IN_CHAT_PUBLIC_PAGE_LAUNCHED) {
    return { robots: { index: false, follow: false } };
  }
  return buildRequestPublicPageMetadata(VIDEO_IN_CHAT_SLUG);
}

export default async function VideoInChatMarketingPage(): Promise<React.ReactElement> {
  if (!VIDEO_IN_CHAT_PUBLIC_PAGE_LAUNCHED) {
    notFound();
  }
  return VideoInChatOverviewPage();
}
