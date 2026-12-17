import { Injectable, Logger, Optional } from '@nestjs/common';

import { describeErrorForLog } from '../../../common/utilities/describe-fetch-failure.utility';
import { FREE_SOURCE_KIND_PREFIX } from '../../free-discovery/constants/free-discovery.constants';
import { FreeDiscoveryService } from '../../free-discovery/services/free-discovery.service';
import { DEEP_FREE_SOURCE_TYPES } from '../constants/deep-free-sources.constants';
import { DEEP_JOB_ACADEMIC_WEIGHT } from '../constants/deep-research.constants';
import { queryKeyOf } from '../utilities/deep-job-query-planner.utility';
import { hitsOfQuery, sourceTypeOf } from '../utilities/deep-job-sources.utility';
import type { PlatformTaggedResult } from '../../platforms/types/platform.types';
import type { FreeDiscoveryHit } from '../../free-discovery/types/free-discovery.types';
import type { DeepJobQueryMeta } from '../types/deep-discovery.types';
import type { DeepJobAcademicFound, DeepJobHit } from '../types/deep-research.types';

/**
 * A job's free-source round for one slice (plan 0.3 item 9, 6.3 P2): the slice's queries and the best sites found so
 * far go to the free public sources through `FreeDiscoveryService`, and what comes back joins the job's links like any
 * engine result, stamped `FREE:<SOURCE>` so the fair selector and the coverage note see where it came from. Jobs only;
 * chat never calls this. A service that is not bound, or fails, gives nothing and never stops the job.
 */
@Injectable()
export class DeepJobFreeSourcesManager {
  private readonly logger = new Logger(DeepJobFreeSourcesManager.name);

  constructor(@Optional() private readonly free?: FreeDiscoveryService) {}

  async run(input: {
    queries: readonly string[];
    meta: Readonly<Record<string, DeepJobQueryMeta>>;
    seedHosts: readonly string[];
  }): Promise<DeepJobAcademicFound> {
    const none: DeepJobAcademicFound = { hits: [], providersUsed: [] };
    if (this.free === undefined || input.queries.length === 0) {
      return none;
    }
    try {
      const outcome = await this.free.search({
        queries: input.queries.map((query) => {
          const meta = input.meta[queryKeyOf(query)];
          return { query, language: meta?.language ?? null, country: meta?.country ?? null };
        }),
        seedHosts: input.seedHosts,
      });
      return {
        hits: this.hitsOf(outcome.hits, input.meta),
        providersUsed: outcome.used.map((id) => `${FREE_SOURCE_KIND_PREFIX}${id}`),
      };
    } catch (error) {
      this.logger.warn(`research.deep free sources failed: ${describeErrorForLog(error)}`);
      return none;
    }
  }

  private hitsOf(
    found: readonly FreeDiscoveryHit[],
    meta: Readonly<Record<string, DeepJobQueryMeta>>,
  ): DeepJobHit[] {
    const groups = new Map<string, FreeDiscoveryHit[]>();
    for (const hit of found) {
      const key = `${hit.source}\u0000${hit.query}`;
      groups.set(key, [...(groups.get(key) ?? []), hit]);
    }
    return [...groups.values()].flatMap((group) => {
      const [first] = group;
      if (first === undefined) {
        return [];
      }
      const kind = `${FREE_SOURCE_KIND_PREFIX}${first.source}`;
      const tagged: PlatformTaggedResult[] = group.map((hit) => ({
        id: hit.url,
        url: hit.url,
        title: hit.title,
        snippet: hit.snippet,
        score: 1,
        freshness: null,
        publishedAt: hit.publishedAt,
        providerKind: kind,
      }));
      const planned = new Map(Object.entries(meta)).get(queryKeyOf(first.query));
      return hitsOfQuery(first.query, tagged, DEEP_JOB_ACADEMIC_WEIGHT).map((hit, position) => ({
        ...hit,
        rankPage: 1,
        rankPosition: position + 1,
        language: group.at(position)?.language ?? planned?.language ?? null,
        country: first.country,
        sourceType: sourceTypeOf(hit.host, DEEP_FREE_SOURCE_TYPES.get(first.source)),
      }));
    });
  }
}
