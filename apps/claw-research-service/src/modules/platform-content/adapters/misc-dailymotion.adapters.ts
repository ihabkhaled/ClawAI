import { z } from 'zod';

import { PLATFORM_CONTENT_ACCEPT_JSON } from '../constants/platform-content.constants';
import { PlatformContentBlockedReason } from '../enums/platform-content-blocked-reason.enum';
import { PlatformContentKind } from '../enums/platform-content-kind.enum';
import { PlatformContentProvenance } from '../enums/platform-content-provenance.enum';
import type {
  PlatformContentAdapter,
  PlatformContentContext,
  PlatformContentMatch,
  PlatformContentReadResult,
} from '../types/platform-content.types';
import { blocked, isBlocked } from '../utilities/blocked.utility';
import { matchDailymotion } from '../utilities/oembed-match.utility';
import { httpsUrlOrUndefined } from '../utilities/text.utility';

const FIELDS =
  'title,description,owner.screenname,created_time,thumbnail_720_url,duration,views_total';

const videoSchema = z.object({
  title: z.string().nullish(),
  description: z.string().nullish(),
  'owner.screenname': z.string().nullish(),
  created_time: z.number().nullish(),
  thumbnail_720_url: z.string().nullish(),
  duration: z.number().nullish(),
  views_total: z.number().nullish(),
});

function durationText(seconds: number): string {
  const minutes = Math.floor(seconds / 60);
  return `${minutes}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;
}

/**
 * Dailymotion's public Data API (no key; verified with one GET on a real public id 2026-12-06). The oEmbed adapter
 * `oembed-dailymotion` matches the same links, and the first match wins: this one is the richer read (description,
 * date, duration, views) and only takes effect where it is registered before the oEmbed one.
 */
export const DAILYMOTION_API_ADAPTER: PlatformContentAdapter = {
  id: 'misc-dailymotion-api',
  hosts: ['api.dailymotion.com'],
  capabilities: { transcript: false, comments: false },
  match(url: URL): PlatformContentMatch | null {
    const found = matchDailymotion(url);
    return found === null
      ? null
      : {
          platform: 'Dailymotion',
          canonicalUrl: found.canonicalUrl,
          kind: PlatformContentKind.VIDEO,
          params: found.params,
        };
  },
  async read(
    match: PlatformContentMatch,
    ctx: PlatformContentContext,
  ): Promise<PlatformContentReadResult> {
    const id = match.params['id'] ?? '';
    const fetched = await ctx.fetchPublic(
      `https://api.dailymotion.com/video/${encodeURIComponent(id)}?fields=${FIELDS}`,
      { accept: PLATFORM_CONTENT_ACCEPT_JSON },
    );
    if (isBlocked(fetched)) {
      return fetched;
    }
    let json: unknown;
    try {
      json = JSON.parse(fetched.text);
    } catch {
      json = null;
    }
    const parsed = videoSchema.safeParse(json);
    const title = parsed.success ? parsed.data.title?.trim() : undefined;
    if (!parsed.success || title === undefined || title === '') {
      return blocked(
        PlatformContentBlockedReason.NOT_FOUND,
        'Dailymotion returned no public data for this video.',
      );
    }
    const data = parsed.data;
    const description = data.description?.trim() ?? '';
    const facts = [
      typeof data.duration === 'number' ? `Duration ${durationText(data.duration)}` : '',
      typeof data.views_total === 'number' ? `${data.views_total} views` : '',
    ].filter((part) => part !== '');
    const caption = [description, facts.length === 0 ? '' : `${facts.join(', ')}.`]
      .filter((p) => p !== '')
      .join('\n');
    const author = data['owner.screenname']?.trim();
    const thumbnailUrl = httpsUrlOrUndefined(data.thumbnail_720_url);
    const created =
      typeof data.created_time === 'number' ? new Date(data.created_time * 1000) : undefined;
    return {
      platform: match.platform,
      canonicalUrl: match.canonicalUrl,
      kind: match.kind,
      title,
      ...(caption === '' ? {} : { caption }),
      ...(author === undefined || author === '' ? {} : { author }),
      ...(created === undefined || Number.isNaN(created.getTime())
        ? {}
        : { publishedAt: created.toISOString() }),
      ...(thumbnailUrl === undefined ? {} : { thumbnailUrl }),
      comments: [],
      provenance: PlatformContentProvenance.LIVE,
      warnings: [],
    };
  },
};
