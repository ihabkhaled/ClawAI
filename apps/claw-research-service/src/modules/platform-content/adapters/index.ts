import type { PlatformContentAdapter } from '../types/platform-content.types';
import { BLOG_FEED_ADAPTERS } from './blog-feed.adapters';
import { FORUM_DEV_ADAPTERS } from './forum-dev.adapters';
import { MISC_PUBLIC_ADAPTERS } from './misc-public.adapters';
import { SOCIAL_API_ADAPTERS } from './social-api.adapters';
import { VIDEO_OEMBED_ADAPTERS } from './video-oembed.adapters';

/**
 * Every platform content adapter, first match wins, so a specific adapter sits before a general one.
 * Each list lives in its own file with one owner: add adapters THERE, never edit this file.
 */
export const PLATFORM_CONTENT_ADAPTER_LIST: readonly PlatformContentAdapter[] = [
  ...VIDEO_OEMBED_ADAPTERS,
  ...SOCIAL_API_ADAPTERS,
  ...FORUM_DEV_ADAPTERS,
  ...BLOG_FEED_ADAPTERS,
  ...MISC_PUBLIC_ADAPTERS,
];
