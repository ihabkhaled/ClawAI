import type { PlatformContentAdapter } from '../types/platform-content.types';
import { ARCHIVE_ITEM_ADAPTER, WAYBACK_PAGE_ADAPTER } from './misc-archive.adapters';
import { DAILYMOTION_API_ADAPTER } from './misc-dailymotion.adapters';
import { DISCORD_INVITE_ADAPTER } from './misc-discord.adapters';
import { ODYSEE_ADAPTER, VK_VIDEO_ADAPTER } from './misc-odysee.adapters';
import { MISC_OG_SITE_ADAPTERS } from './misc-og-sites.adapters';
import { RUTUBE_ADAPTER } from './misc-rutube.adapters';

/**
 * Public pages that need no key: image hosts, a Discord invite, Dailymotion's Data API (shadowed by the oEmbed
 * adapter while that one is listed first), Rutube, Odysee, VK (answered honestly, never fetched) and the Internet
 * Archive. `adapters/index.ts` already imports this list, so only this file changes.
 */
export const MISC_PUBLIC_ADAPTERS: readonly PlatformContentAdapter[] = [
  ...MISC_OG_SITE_ADAPTERS,
  DISCORD_INVITE_ADAPTER,
  DAILYMOTION_API_ADAPTER,
  RUTUBE_ADAPTER,
  ODYSEE_ADAPTER,
  VK_VIDEO_ADAPTER,
  WAYBACK_PAGE_ADAPTER,
  ARCHIVE_ITEM_ADAPTER,
];
