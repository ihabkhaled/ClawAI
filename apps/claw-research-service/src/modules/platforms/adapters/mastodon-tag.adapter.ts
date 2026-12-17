import { Injectable } from '@nestjs/common';

import { PlatformApiKind } from '../../../generated/prisma';
import {
  MASTODON_TAG_TIMELINE_PATH,
  PLATFORM_ACCEPT_JSON,
  PLATFORM_SOCIAL_TITLE_MAX_CHARS,
} from '../constants/platform-api.constants';
import { PlatformHostRefusedError } from '../errors/platform-host-refused.error';
import { mastodonTagsOf } from '../utilities/mastodon-tag.utility';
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
 * Mastodon public hashtag timeline of ONE instance, named by the platform row's first domain (data: each instance is a
 * row). No token is sent. An instance that closes its public timeline answers 422 or 401: the call fails and the job
 * goes on. Hits are the statuses' own public links; the status text is stripped of markup and cut.
 */
@Injectable()
export class MastodonTagAdapter implements PlatformApiAdapter {
  readonly kind = PlatformApiKind.MASTODON_TAG;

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
    const hits: PlatformApiHit[] = [];
    let firstFailure: unknown = null;
    for (const tag of mastodonTagsOf(request.query)) {
      try {
        const params = new URLSearchParams({ limit: String(request.maxResults) });
        const body = await platformApiGet(
          `https://${host}${MASTODON_TAG_TIMELINE_PATH}${encodeURIComponent(tag)}?${params.toString()}`,
          {
            label: this.kind,
            accept: PLATFORM_ACCEPT_JSON,
            signal: context.signal,
            onNetworkCall: context.onNetworkCall,
            instanceHost: host,
          },
        );
        hits.push(...this.parse(body, request.maxResults));
      } catch (error) {
        firstFailure ??= error;
      }
    }
    if (hits.length === 0 && firstFailure !== null) {
      throw firstFailure;
    }
    const unique = new Map(hits.map((hit) => [hit.url, hit]));
    return [...unique.values()].slice(0, request.maxResults);
  }

  parse(body: string, maxResults: number): PlatformApiHit[] {
    const statuses = arrayOrEmpty(parsePlatformJson<unknown>(body, this.kind));
    return statuses.slice(0, maxResults).flatMap((raw): PlatformApiHit[] => {
      const status = recordOrNull(raw);
      const url = httpUrlOrNull(status?.['url']);
      const text = plainTextOf(status?.['content']);
      if (status === null || url === null || !url.startsWith('https://') || text === null) {
        return [];
      }
      const account = recordOrNull(status['account']);
      const acct = plainTextOf(account?.['acct'], 120);
      const warning = plainTextOf(status['spoiler_text'], 200);
      const boosts = numberOrNull(status['reblogs_count']);
      const favourites = numberOrNull(status['favourites_count']);
      return [
        {
          title: `${acct === null ? 'Mastodon' : `@${acct}`}: ${text.slice(0, PLATFORM_SOCIAL_TITLE_MAX_CHARS)}`,
          url,
          snippet: joinParts([
            warning === null ? null : `[Content warning: ${warning}]`,
            text,
            favourites === null ? null : `${String(favourites)} favourites`,
            boosts === null ? null : `${String(boosts)} boosts`,
          ]),
          publishedAt: stringOrNull(status['created_at']),
        },
      ];
    });
  }
}
