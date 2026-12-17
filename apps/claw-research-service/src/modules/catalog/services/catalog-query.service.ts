import { Injectable } from '@nestjs/common';

import {
  CATALOG_CANDIDATE_ATTEMPTS,
  CATALOG_CANDIDATE_CONCURRENCY,
} from '../constants/catalog.constants';
import { runWithConcurrencyLimit } from '../../../common/utilities/concurrency-pool.utility';
import { CatalogReaderManager } from '../managers/catalog-reader.manager';
import { CatalogSourceRepository } from '../repositories/catalog-source.repository';
import { filterOfSourcesQuery } from '../utilities/catalog-filter.utility';
import { toSourceBrief } from '../utilities/catalog-view.utility';
import { CatalogFetcherService } from './catalog-fetcher.service';
import { CatalogSettingsService } from './catalog-settings.service';
import type { CatalogCandidatesQueryDto, CatalogSourcesQueryDto } from '../dto/catalog-query.dto';
import type { CatalogFetchFailure } from '../enums/catalog-fetch-failure.enum';
import type { CatalogDiscoveryCandidate, CatalogSourceBrief } from '../types/catalog.types';

/**
 * What other slices ask the catalogue: the enabled sources for given countries, languages and types (best-proven
 * first, capped by a setting), and the recent links of their feeds as discovery candidates. A feed that cannot be read
 * today contributes nothing and breaks nothing.
 */
@Injectable()
export class CatalogQueryService {
  constructor(
    private readonly sources: CatalogSourceRepository,
    private readonly reader: CatalogReaderManager,
    private readonly fetcher: CatalogFetcherService,
    private readonly settings: CatalogSettingsService,
  ) {}

  async sourcesFor(query: CatalogSourcesQueryDto): Promise<CatalogSourceBrief[]> {
    const rows = await this.sources.pick(filterOfSourcesQuery(query), this.cap(query.limit));
    return rows.map(toSourceBrief);
  }

  async candidatesFor(query: CatalogCandidatesQueryDto): Promise<CatalogDiscoveryCandidate[]> {
    const rows = await this.sources.pick(
      filterOfSourcesQuery({ ...query, withFeed: true }),
      this.cap(query.limit),
    );
    const limits = { ...this.settings.readLimits(), maxAttempts: CATALOG_CANDIDATE_ATTEMPTS };
    const perSource = query.perSource ?? this.settings.candidatesPerSource();
    const failures = new Map<string, CatalogFetchFailure>();
    const fetcher = this.fetcher.forUser(query.userId, failures);
    const found: CatalogDiscoveryCandidate[] = [];
    await runWithConcurrencyLimit(rows, CATALOG_CANDIDATE_CONCURRENCY, async (row) => {
      const run = await this.reader.read(
        { domain: row.domain, homeUrl: row.homeUrl, feedUrl: row.feedUrl, isForum: false },
        fetcher,
        limits,
      );
      found.push(
        ...(run.result?.items ?? []).slice(0, perSource).map((item) => ({
          url: item.url,
          title: item.title,
          publishedAt: item.publishedAt,
          snippet: item.summary,
          sourceId: row.id,
          domain: row.domain,
          countries: row.countries,
          languages: row.languages,
          sourceType: row.sourceType,
          ownershipLabel: row.ownershipLabel,
          discoveredVia: 'CATALOG_FEED' as const,
        })),
      );
    });
    return found;
  }

  private cap(requested: number | undefined): number {
    const max = this.settings.sourcesPerRequestMax();
    return Math.min(requested ?? max, max);
  }
}
