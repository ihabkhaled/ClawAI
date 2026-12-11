import { Injectable, Logger } from '@nestjs/common';

import { waitAtMost } from '../../../common/utilities/wait-at-most.utility';
import { extractPageContent } from '../../fetch/utilities/page-content.utility';
import {
  toRawSnapshotUrl,
  waybackTimestampToIso,
} from '../../fetch/utilities/wayback-snapshot.utility';
import type {
  WaybackAvailabilityResponse,
  WaybackSnapshot,
} from '../../fetch/types/wayback-availability.types';
import { SearchExecutionService } from '../../search/services/search-execution.service';
import {
  PLATFORM_CONTENT_ACCEPT_HTML,
  PLATFORM_CONTENT_ACCEPT_JSON,
  PLATFORM_CONTENT_ARCHIVE_HOSTS,
  PLATFORM_CONTENT_SNIPPET_MAX_RESULTS,
  PLATFORM_CONTENT_WAYBACK_AVAILABILITY_URL,
} from '../constants/platform-content.constants';
import { PlatformContentProvenance } from '../enums/platform-content-provenance.enum';
import type {
  PlatformContentContext,
  PlatformContentMatch,
  PlatformContentRecord,
} from '../types/platform-content.types';
import { isBlocked } from '../utilities/blocked.utility';
import { bareHost } from '../utilities/url.utility';
import { PlatformContentFetchService } from './platform-content-fetch.service';

/**
 * What is tried when the platform says no, in this order: (1) the Internet Archive's closest snapshot,
 * labelled `archived`; (2) the research search's snippet for the link, labelled `snippet`. Both are honest
 * labels: neither is the live page. A refusal is never worked around.
 */
@Injectable()
export class PlatformContentFallbackService {
  private readonly logger = new Logger(PlatformContentFallbackService.name);

  constructor(
    private readonly fetcher: PlatformContentFetchService,
    private readonly search: SearchExecutionService,
  ) {}

  async archived(
    match: PlatformContentMatch,
    signal: AbortSignal,
  ): Promise<PlatformContentRecord | null> {
    try {
      const ctx = this.fetcher.createContext(signal, PLATFORM_CONTENT_ARCHIVE_HOSTS);
      const closest = await this.closestSnapshot(ctx, match.canonicalUrl);
      if (closest === null) {
        return null;
      }
      const page = await ctx.fetchPublic(toRawSnapshotUrl(closest.url, closest.timestamp), {
        accept: PLATFORM_CONTENT_ACCEPT_HTML,
      });
      return isBlocked(page) ? null : this.archivedRecord(match, page.text, closest.timestamp);
    } catch (error) {
      this.logger.debug(
        `platform-content archive miss: ${error instanceof Error ? error.name : 'unknown'}`,
      );
      return null;
    }
  }

  private async closestSnapshot(
    ctx: PlatformContentContext,
    canonicalUrl: string,
  ): Promise<WaybackSnapshot | null> {
    const lookup = await ctx.fetchPublic(
      `${PLATFORM_CONTENT_WAYBACK_AVAILABILITY_URL}?url=${encodeURIComponent(canonicalUrl)}`,
      { accept: PLATFORM_CONTENT_ACCEPT_JSON },
    );
    if (isBlocked(lookup)) {
      return null;
    }
    const closest = (JSON.parse(lookup.text) as WaybackAvailabilityResponse).archived_snapshots
      ?.closest;
    return closest?.available === true && closest.url && closest.timestamp
      ? { url: closest.url, timestamp: closest.timestamp }
      : null;
  }

  private archivedRecord(
    match: PlatformContentMatch,
    html: string,
    timestamp: string,
  ): PlatformContentRecord | null {
    const content = extractPageContent(html, match.canonicalUrl);
    if (content.content.trim().length === 0 && !content.title) {
      return null;
    }
    const day = waybackTimestampToIso(timestamp).slice(0, 10);
    return {
      platform: match.platform,
      canonicalUrl: match.canonicalUrl,
      kind: match.kind,
      ...(content.title ? { title: content.title } : {}),
      caption: content.content,
      comments: [],
      provenance: PlatformContentProvenance.ARCHIVED,
      warnings: [`Archived copy captured ${day} (web.archive.org). This is not the live page.`],
    };
  }

  /**
   * `msLeft` is what remains of the reader's deadline. A search provider that hangs is left behind
   * (the search itself goes on and settles its own usage); with no time left no search is started.
   */
  async snippet(
    userId: string,
    match: PlatformContentMatch,
    msLeft: number,
  ): Promise<PlatformContentRecord | null> {
    if (msLeft <= 0) {
      return null;
    }
    try {
      const search = this.search.execute(userId, {
        query: match.canonicalUrl,
        maxResults: PLATFORM_CONTENT_SNIPPET_MAX_RESULTS,
      });
      const waited = await waitAtMost(search, msLeft);
      if (!waited.done) {
        this.logger.debug('platform-content snippet miss: out of time');
        return null;
      }
      const wanted = bareHost(new URL(match.canonicalUrl));
      const hit =
        waited.value.results.find(
          (result) => this.sameHost(result.url, wanted) && result.snippet,
        ) ?? null;
      if (!hit?.snippet) {
        return null;
      }
      return {
        platform: match.platform,
        canonicalUrl: match.canonicalUrl,
        kind: match.kind,
        title: hit.title,
        caption: hit.snippet,
        ...(hit.publishedAt === null ? {} : { publishedAt: hit.publishedAt }),
        comments: [],
        provenance: PlatformContentProvenance.SNIPPET,
        warnings: ['Search snippet only: the page itself could not be read.'],
      };
    } catch (error) {
      this.logger.debug(
        `platform-content snippet miss: ${error instanceof Error ? error.name : 'unknown'}`,
      );
      return null;
    }
  }

  private sameHost(url: string, wanted: string): boolean {
    try {
      return bareHost(new URL(url)) === wanted;
    } catch {
      return false;
    }
  }
}
