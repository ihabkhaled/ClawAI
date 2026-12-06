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
import { httpsUrlOrUndefined, toIsoDate } from '../utilities/text.utility';
import { bareHost, pathSegments } from '../utilities/url.utility';

const RUTUBE_ID = /^[0-9a-f]{32}$/iu;
export const RUTUBE_HOST = 'rutube.ru';

const videoSchema = z.object({
  title: z.string().nullish(),
  description: z.string().nullish(),
  author: z.object({ name: z.string().nullish() }).nullish(),
  created_ts: z.string().nullish(),
  thumbnail_url: z.string().nullish(),
});

/**
 * Rutube's own public video API. The not-found answer was verified with one GET (probe 2026-12-06); a real public
 * video was not read, so the field names follow Rutube's documented shape and a missing field is simply left out.
 */
export const RUTUBE_ADAPTER: PlatformContentAdapter = {
  id: 'misc-rutube',
  hosts: [RUTUBE_HOST],
  capabilities: { transcript: false, comments: false },
  match(url: URL): PlatformContentMatch | null {
    const [kind, id] = pathSegments(url);
    if (
      bareHost(url) !== RUTUBE_HOST ||
      kind !== 'video' ||
      id === undefined ||
      !RUTUBE_ID.test(id)
    ) {
      return null;
    }
    const lower = id.toLowerCase();
    return {
      platform: 'Rutube',
      canonicalUrl: `https://rutube.ru/video/${lower}/`,
      kind: PlatformContentKind.VIDEO,
      params: { id: lower },
    };
  },
  async read(
    match: PlatformContentMatch,
    ctx: PlatformContentContext,
  ): Promise<PlatformContentReadResult> {
    const id = match.params['id'] ?? '';
    const fetched = await ctx.fetchPublic(
      `https://rutube.ru/api/video/${encodeURIComponent(id)}/`,
      {
        accept: PLATFORM_CONTENT_ACCEPT_JSON,
      },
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
        'Rutube returned no public data for this video.',
      );
    }
    const description = parsed.data.description?.trim() ?? '';
    const author = parsed.data.author?.name?.trim();
    const publishedAt = toIsoDate(parsed.data.created_ts);
    const thumbnailUrl = httpsUrlOrUndefined(parsed.data.thumbnail_url);
    return {
      platform: match.platform,
      canonicalUrl: match.canonicalUrl,
      kind: match.kind,
      title,
      ...(description === '' ? {} : { caption: description }),
      ...(author === undefined || author === '' ? {} : { author }),
      ...(publishedAt === undefined ? {} : { publishedAt }),
      ...(thumbnailUrl === undefined ? {} : { thumbnailUrl }),
      comments: [],
      provenance: PlatformContentProvenance.LIVE,
      warnings: [],
    };
  },
};
