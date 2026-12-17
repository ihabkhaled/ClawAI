import { Injectable } from '@nestjs/common';

import { PlatformApiKind } from '../../../generated/prisma';
import {
  BLUESKY_AT_URI_PATTERN,
  BLUESKY_HANDLE_PATTERN,
  BLUESKY_POST_URL,
  BLUESKY_SEARCH_URL,
  PLATFORM_ACCEPT_JSON,
  PLATFORM_SOCIAL_TITLE_MAX_CHARS,
} from '../constants/platform-api.constants';
import { arrayOrEmpty, numberOrNull, recordOrNull } from '../utilities/platform-json.utility';
import { platformApiGet } from '../utilities/platform-http.utility';
import {
  joinParts,
  parsePlatformJson,
  plainTextOf,
  stringOrNull,
} from '../utilities/platform-text.utility';
import type { PlatformApiAdapter } from './platform-api-adapter.interface';
import type {
  PlatformApiContext,
  PlatformApiHit,
  PlatformApiRequest,
} from '../types/platform.types';

/**
 * Bluesky keyword search over posts, with no sign-in: `app.bsky.feed.searchPosts` on `api.bsky.app` (measured
 * 2026-12-17: `public.api.bsky.app` answers 403 to the same call, so it is not used here). If Bluesky closes this door
 * the call fails with an HTTP error and the platform simply gives nothing; no login, token or workaround is added.
 * A post has no title: its text opens the title and fills the snippet, both stripped of markup and cut.
 */
@Injectable()
export class BlueskySearchAdapter implements PlatformApiAdapter {
  readonly kind = PlatformApiKind.BLUESKY_SEARCH;

  async search(
    request: PlatformApiRequest,
    context: PlatformApiContext,
  ): Promise<PlatformApiHit[]> {
    const params = new URLSearchParams({
      q: request.query,
      limit: String(request.maxResults),
      sort: 'top',
    });
    const body = await platformApiGet(`${BLUESKY_SEARCH_URL}?${params.toString()}`, {
      label: this.kind,
      accept: PLATFORM_ACCEPT_JSON,
      signal: context.signal,
      onNetworkCall: context.onNetworkCall,
    });
    return this.parse(body, request.maxResults);
  }

  parse(body: string, maxResults: number): PlatformApiHit[] {
    const posts = arrayOrEmpty(
      recordOrNull(parsePlatformJson<unknown>(body, this.kind))?.['posts'],
    );
    return posts.slice(0, maxResults).flatMap((raw): PlatformApiHit[] => {
      const post = recordOrNull(raw);
      const author = recordOrNull(post?.['author']);
      const handle = stringOrNull(author?.['handle']);
      const rkey = BLUESKY_AT_URI_PATTERN.exec(stringOrNull(post?.['uri']) ?? '')?.[1];
      const text = plainTextOf(recordOrNull(post?.['record'])?.['text']);
      if (
        handle === null ||
        !BLUESKY_HANDLE_PATTERN.test(handle) ||
        rkey === undefined ||
        text === null
      ) {
        return [];
      }
      const name = plainTextOf(author?.['displayName'], 80);
      const likes = numberOrNull(post?.['likeCount']);
      const replies = numberOrNull(post?.['replyCount']);
      return [
        {
          title: `${name ?? `@${handle}`}: ${text.slice(0, PLATFORM_SOCIAL_TITLE_MAX_CHARS)}`,
          url: `${BLUESKY_POST_URL}${handle}/post/${rkey}`,
          snippet: joinParts([
            text,
            likes === null ? null : `${String(likes)} likes`,
            replies === null ? null : `${String(replies)} replies`,
          ]),
          publishedAt: stringOrNull(recordOrNull(post?.['record'])?.['createdAt']),
        },
      ];
    });
  }
}
