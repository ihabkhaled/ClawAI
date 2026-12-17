import { Injectable } from '@nestjs/common';

import { PlatformApiKind } from '../../../generated/prisma';
import {
  LEMMY_POST_PATH_PREFIX,
  LEMMY_SEARCH_PATH,
  PLATFORM_ACCEPT_JSON,
} from '../constants/platform-api.constants';
import { PlatformHostRefusedError } from '../errors/platform-host-refused.error';
import { toKeywordQuery } from '../utilities/keyword-query.utility';
import { arrayOrEmpty, numberOrNull, recordOrNull } from '../utilities/platform-json.utility';
import { platformApiGet } from '../utilities/platform-http.utility';
import { isPlatformDomain } from '../utilities/platform-shape.utility';
import {
  httpUrlOrNull,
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
 * Lemmy post search on ONE instance, named by the platform row's first domain (data: each instance is a row), through
 * the public `GET /api/v3/search?type_=Posts`. No token is sent. The hit link is the post page on that instance
 * (`https://<instance>/post/<id>`), which the Lemmy post reader of the chat link reader can read; the title and body
 * excerpt are stripped of markup and cut.
 */
@Injectable()
export class LemmySearchAdapter implements PlatformApiAdapter {
  readonly kind = PlatformApiKind.LEMMY_SEARCH;

  async search(
    request: PlatformApiRequest,
    context: PlatformApiContext,
  ): Promise<PlatformApiHit[]> {
    const host = request.host ?? '';
    if (!isPlatformDomain(host)) {
      throw new PlatformHostRefusedError(
        host.length === 0 ? '(no instance)' : '(invalid instance)',
      );
    }
    const params = new URLSearchParams({
      q: toKeywordQuery(request.query),
      type_: 'Posts',
      sort: 'TopAll',
      listing_type: 'All',
      limit: String(request.maxResults),
    });
    const body = await platformApiGet(`https://${host}${LEMMY_SEARCH_PATH}?${params.toString()}`, {
      label: this.kind,
      accept: PLATFORM_ACCEPT_JSON,
      signal: context.signal,
      onNetworkCall: context.onNetworkCall,
      instanceHost: host,
    });
    return this.parse(body, request.maxResults, host);
  }

  /** `host` is the instance the answer came from; without it nothing can be linked, so nothing is returned. */
  parse(body: string, maxResults: number, host = ''): PlatformApiHit[] {
    if (!isPlatformDomain(host)) {
      return [];
    }
    const rows = arrayOrEmpty(recordOrNull(parsePlatformJson<unknown>(body, this.kind))?.['posts']);
    return rows.slice(0, maxResults).flatMap((raw): PlatformApiHit[] => {
      const row = recordOrNull(raw);
      const post = recordOrNull(row?.['post']);
      const id = numberOrNull(post?.['id']);
      const title = plainTextOf(post?.['name'], 300);
      if (
        post === null ||
        id === null ||
        !Number.isSafeInteger(id) ||
        id <= 0 ||
        title === null ||
        post['removed'] === true ||
        post['deleted'] === true
      ) {
        return [];
      }
      const community = plainTextOf(recordOrNull(row?.['community'])?.['name'], 80);
      const counts = recordOrNull(row?.['counts']);
      const link = httpUrlOrNull(post['url']);
      const score = numberOrNull(counts?.['score']);
      const comments = numberOrNull(counts?.['comments']);
      return [
        {
          title,
          url: `https://${host}${LEMMY_POST_PATH_PREFIX}${String(id)}`,
          snippet:
            plainTextOf(post['body']) ??
            joinParts([
              community === null ? null : `c/${community}`,
              link === null ? null : `Link: ${link}`,
              score === null ? null : `${String(score)} points`,
              comments === null ? null : `${String(comments)} comments`,
            ]),
          publishedAt: stringOrNull(post['published']),
        },
      ];
    });
  }
}
