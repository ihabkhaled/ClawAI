import { Injectable } from '@nestjs/common';

import {
  COMMON_CRAWL_CDX_PATH,
  COMMON_CRAWL_COLLECTIONS_TTL_MS,
  COMMON_CRAWL_COLLECTIONS_URL,
  COMMON_CRAWL_HOST,
  FREE_SOURCE_HOSTS,
} from '../constants/free-discovery.constants';
import {
  commonCrawlCaptureSchema,
  commonCrawlCollectionsSchema,
} from '../schemas/free-source-reply.schemas';
import { FreeSourceId } from '../enums/free-source-id.enum';
import {
  freeSourceGet,
  jsonLineOrNull,
  parseFreeSourceJson,
} from '../utilities/free-source-http.utility';
import {
  bareHosts,
  titleFromUrl,
  urlWordPattern,
  urlWordsOf,
} from '../utilities/free-source-words.utility';
import type {
  FreeSourceAdapter,
  FreeSourceHit,
  FreeSourceRequest,
} from '../types/free-discovery.types';

/**
 * The Common Crawl URL index (https://index.commoncrawl.org), a free community service. It lists crawled addresses, not
 * text, so it cannot answer a topic by itself: for the best sites the job already found it lists more pages of those
 * sites whose address contains a distinctive word of the topic. Calls are few (one per site) and paced gently; a large
 * site can make the index answer slowly, in which case the call times out and the job goes on.
 */
@Injectable()
export class CommonCrawlAdapter implements FreeSourceAdapter {
  readonly id = FreeSourceId.COMMON_CRAWL;
  private cached: { endpoint: string; until: number } | null = null;

  isReady(): boolean {
    return true;
  }

  async search(request: FreeSourceRequest): Promise<FreeSourceHit[]> {
    const words = urlWordsOf(request.query);
    const hosts = bareHosts(request.seedHosts, request.seedHosts.length);
    if (words.length === 0 || hosts.length === 0) {
      return [];
    }
    const endpoint = await this.endpoint(request);
    const hits: FreeSourceHit[] = [];
    for (const host of hosts) {
      const params = new URLSearchParams({
        url: host,
        matchType: 'domain',
        output: 'json',
        limit: String(request.maxResults),
      });
      params.append('filter', 'status:200');
      params.append('filter', 'mime:text/html');
      params.append('filter', `url:${urlWordPattern(words)}`);
      const body = await this.get(`${endpoint}?${params.toString()}`, request);
      hits.push(...this.parse(body));
    }
    return hits;
  }

  /** One JSON object per line; a line that does not fit the shape is skipped, an empty reply is no hits. */
  parse(body: string): FreeSourceHit[] {
    const hits: FreeSourceHit[] = [];
    for (const line of body.split('\n')) {
      if (line.trim().length === 0) {
        continue;
      }
      const capture = commonCrawlCaptureSchema.safeParse(jsonLineOrNull(line));
      if (capture.success) {
        hits.push({
          url: capture.data.url,
          title: titleFromUrl(capture.data.url),
          snippet: 'Listed in the Common Crawl index.',
          publishedAt: null,
          language: null,
        });
      }
    }
    return hits;
  }

  private get(url: string, request: FreeSourceRequest): Promise<string> {
    return freeSourceGet(url, {
      label: this.id,
      hosts: FREE_SOURCE_HOSTS.get(this.id) ?? new Set(),
      maxBytes: request.maxBytes,
      timeoutMs: request.timeoutMs,
      beforeCall: request.beforeCall,
    });
  }

  /** The newest index, from the published list; the endpoint is checked to be on the index host and of the known shape. */
  private async endpoint(request: FreeSourceRequest): Promise<string> {
    if (this.cached !== null && this.cached.until > Date.now()) {
      return this.cached.endpoint;
    }
    const body = await this.get(COMMON_CRAWL_COLLECTIONS_URL, request);
    const parsed = commonCrawlCollectionsSchema.safeParse(parseFreeSourceJson(body, this.id));
    const newest = parsed.success ? parsed.data[0] : undefined;
    const url = URL.canParse(newest?.['cdx-api'] ?? '') ? new URL(newest?.['cdx-api'] ?? '') : null;
    if (
      url?.protocol !== 'https:' ||
      url.hostname !== COMMON_CRAWL_HOST ||
      !COMMON_CRAWL_CDX_PATH.test(url.pathname)
    ) {
      throw new Error(`${this.id} list of indexes does not match the expected shape`);
    }
    this.cached = {
      endpoint: url.origin + url.pathname,
      until: Date.now() + COMMON_CRAWL_COLLECTIONS_TTL_MS,
    };
    return this.cached.endpoint;
  }
}
