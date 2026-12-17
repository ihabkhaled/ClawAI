import type { PlatformContentAdapter } from '../types/platform-content.types';
import { BILIBILI_ADAPTER } from './social-bilibili.adapters';
import { BLUESKY_ADAPTER } from './social-bluesky.adapters';
import { KICK_ADAPTER } from './social-kick.adapters';
import { LEMMY_ADAPTER } from './social-lemmy.adapters';
import { MASTODON_ADAPTER } from './social-mastodon.adapters';
import {
  FACEBOOK_ADAPTER,
  INSTAGRAM_ADAPTER,
  LINKEDIN_ADAPTER,
  THREADS_ADAPTER,
  TWITCH_ADAPTER,
} from './social-og-platforms.adapters';
import { REDDIT_ADAPTER } from './social-reddit.adapters';
import { TELEGRAM_ADAPTER } from './social-telegram.adapters';

/** Social platforms read from a public API or the og preview of a public page; first match wins, hosts are disjoint. */
export const SOCIAL_API_ADAPTERS: readonly PlatformContentAdapter[] = [
  BLUESKY_ADAPTER,
  MASTODON_ADAPTER,
  LEMMY_ADAPTER,
  TELEGRAM_ADAPTER,
  REDDIT_ADAPTER,
  THREADS_ADAPTER,
  INSTAGRAM_ADAPTER,
  FACEBOOK_ADAPTER,
  LINKEDIN_ADAPTER,
  TWITCH_ADAPTER,
  KICK_ADAPTER,
  BILIBILI_ADAPTER,
];
