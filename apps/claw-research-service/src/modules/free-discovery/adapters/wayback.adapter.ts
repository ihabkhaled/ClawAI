import { Injectable } from '@nestjs/common';

import {
  FREE_SOURCE_HOSTS,
  WAYBACK_CDX_URL,
  WAYBACK_DAY_CHARS,
} from '../constants/free-discovery.constants';
import { waybackRowSchema } from '../schemas/free-source-reply.schemas';
import { FreeSourceId } from '../enums/free-source-id.enum';
import { freeSourceGet, parseFreeSourceJson } from '../utilities/free-source-http.utility';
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
 * The Internet Archive's Wayback CDX index (https://web.archive.org/cdx/search/cdx), as a discovery source: for the best
 * sites the job already found it lists archived pages of those sites whose address contains a distinctive word of the
 * topic, which finds pages that are gone or hard to reach. The hit is the ORIGINAL address; the safe reader already
 * falls back to the archived copy when the live page is gone. Calls are few and paced gently; the Archive limits heavy
 * automated use and is sometimes offline, in which case the job goes on without it.
 */
@Injectable()
export class WaybackAdapter implements FreeSourceAdapter {
  readonly id = FreeSourceId.WAYBACK;

  isReady(): boolean {
    return true;
  }

  async search(request: FreeSourceRequest): Promise<FreeSourceHit[]> {
    const words = urlWordsOf(request.query);
    const hosts = bareHosts(request.seedHosts, request.seedHosts.length);
    if (words.length === 0 || hosts.length === 0) {
      return [];
    }
    const hits: FreeSourceHit[] = [];
    for (const host of hosts) {
      const params = new URLSearchParams({
        url: `${host}/*`,
        output: 'json',
        limit: String(request.maxResults),
        collapse: 'urlkey',
        fl: 'original,timestamp',
      });
      params.append('filter', 'statuscode:200');
      params.append('filter', 'mimetype:text/html');
      params.append('filter', `original:${urlWordPattern(words)}`);
      const body = await freeSourceGet(`${WAYBACK_CDX_URL}?${params.toString()}`, {
        label: this.id,
        hosts: FREE_SOURCE_HOSTS.get(this.id) ?? new Set(),
        maxBytes: request.maxBytes,
        timeoutMs: request.timeoutMs,
        beforeCall: request.beforeCall,
      });
      hits.push(...this.parse(body));
    }
    return hits;
  }

  /** A JSON array whose first row is the header; a row that does not fit is skipped, an empty reply is no hits. */
  parse(body: string): FreeSourceHit[] {
    if (body.trim().length === 0) {
      return [];
    }
    const rows = parseFreeSourceJson(body, this.id);
    if (!Array.isArray(rows)) {
      throw new Error(`${this.id} reply does not match the expected shape`);
    }
    const hits: FreeSourceHit[] = [];
    for (const row of rows.slice(1)) {
      const parsed = waybackRowSchema.safeParse(row);
      if (parsed.success) {
        const [url, timestamp] = parsed.data;
        hits.push({
          url,
          title: titleFromUrl(url),
          snippet: `Archived by the Internet Archive on ${timestamp.slice(0, WAYBACK_DAY_CHARS)}.`,
          publishedAt: null,
          language: null,
        });
      }
    }
    return hits;
  }
}
