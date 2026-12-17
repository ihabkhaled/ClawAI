import { Injectable, Logger, Optional } from '@nestjs/common';
import { CachedSettingsReader } from '@claw/shared-settings';

import { describeErrorForLog } from '../../../common/utilities/describe-fetch-failure.utility';
import { CommonCrawlAdapter } from '../adapters/common-crawl.adapter';
import { GdeltAdapter } from '../adapters/gdelt.adapter';
import { MarginaliaAdapter } from '../adapters/marginalia.adapter';
import { WaybackAdapter } from '../adapters/wayback.adapter';
import { FreeSourceRateLimitedError } from '../errors/free-source-rate-limited.error';
import { readFreeDiscoveryTunables } from '../utilities/free-discovery-tunables.utility';
import { vetFreeHits } from '../utilities/free-source-hit.utility';
import type { FreeSourceId } from '../enums/free-source-id.enum';
import type {
  FreeDiscoveryHit,
  FreeDiscoveryOutcome,
  FreeDiscoveryRequest,
  FreeDiscoveryTunables,
  FreeSourceAdapter,
} from '../types/free-discovery.types';

/**
 * The free public discovery sources of a Deep research job (GDELT, Marginalia, Common Crawl index, Wayback index),
 * asked in parallel, each at its own published pace. Every reply is hostile input: the adapter parses it against a
 * schema under a size cap, then the hits are vetted (address, text, duplicates) before anything leaves this service.
 * A source that is switched off, not ready (no key), failing, limited or down is left out and NEVER throws: the job
 * goes on with the other rows. A rate limit sets that source aside for the discovery back-off.
 */
@Injectable()
export class FreeDiscoveryService {
  private readonly logger = new Logger(FreeDiscoveryService.name);
  private readonly adapters: readonly FreeSourceAdapter[];
  /** When each source may be called next (its gap), and until when a rate limit keeps it aside. */
  private readonly nextCallAt = new Map<FreeSourceId, number>();
  private readonly pausedUntil = new Map<FreeSourceId, number>();

  constructor(
    gdelt: GdeltAdapter,
    marginalia: MarginaliaAdapter,
    commonCrawl: CommonCrawlAdapter,
    wayback: WaybackAdapter,
    @Optional() private readonly reader?: CachedSettingsReader,
  ) {
    this.adapters = [gdelt, marginalia, commonCrawl, wayback];
  }

  async search(request: FreeDiscoveryRequest): Promise<FreeDiscoveryOutcome> {
    const tunables = readFreeDiscoveryTunables(this.reader);
    const ready = this.adapters.filter(
      (adapter) =>
        tunables.enabled[adapter.id] && this.isReady(adapter) && !this.isPaused(adapter.id),
    );
    const outcome: FreeDiscoveryOutcome = { hits: [], used: [], failed: [] };
    const parts = await Promise.all(ready.map((adapter) => this.ask(adapter, request, tunables)));
    for (const part of parts) {
      outcome.hits.push(...part.hits);
      if (part.hits.length > 0) {
        outcome.used.push(part.id);
      }
      if (part.failed) {
        outcome.failed.push(part.id);
      }
    }
    return outcome;
  }

  /** One source over the slice's queries, one after the other; the first failure ends that source's turn. */
  private async ask(
    adapter: FreeSourceAdapter,
    request: FreeDiscoveryRequest,
    tunables: FreeDiscoveryTunables,
  ): Promise<{ id: FreeSourceId; hits: FreeDiscoveryHit[]; failed: boolean }> {
    const hits: FreeDiscoveryHit[] = [];
    const queries = request.queries.slice(0, tunables.queriesPerSlice);
    try {
      for (const query of queries) {
        const raw = await adapter.search({
          query: query.query,
          language: query.language,
          country: query.country,
          seedHosts: request.seedHosts.slice(0, tunables.seedHosts),
          maxResults: tunables.resultsPerCall,
          maxBytes: tunables.maxReplyBytes,
          timeoutMs: tunables.callTimeoutMs,
          lookbackDays: tunables.gdeltLookbackDays,
          beforeCall: () => this.waitForTurn(adapter.id, tunables.minIntervalMs[adapter.id]),
        });
        for (const hit of vetFreeHits(raw, tunables.resultsPerCall)) {
          hits.push({ ...hit, source: adapter.id, query: query.query, country: query.country });
        }
      }
      return { id: adapter.id, hits, failed: false };
    } catch (error) {
      if (error instanceof FreeSourceRateLimitedError) {
        this.pausedUntil.set(adapter.id, Date.now() + tunables.rateLimitBackoffMs);
      }
      this.logger.warn(
        `research.deep free source failed id=${adapter.id}: ${describeErrorForLog(error)}`,
      );
      return { id: adapter.id, hits, failed: true };
    }
  }

  private isReady(adapter: FreeSourceAdapter): boolean {
    try {
      return adapter.isReady();
    } catch {
      return false;
    }
  }

  private isPaused(id: FreeSourceId): boolean {
    return (this.pausedUntil.get(id) ?? 0) > Date.now();
  }

  /** Reserves the source's next slot at once, so parallel callers queue instead of bursting, then waits for it. */
  private async waitForTurn(id: FreeSourceId, gapMs: number): Promise<void> {
    const now = Date.now();
    const at = Math.max(now, this.nextCallAt.get(id) ?? 0);
    this.nextCallAt.set(id, at + gapMs);
    if (at > now) {
      await new Promise<void>((resolve) => setTimeout(resolve, at - now));
    }
  }
}
