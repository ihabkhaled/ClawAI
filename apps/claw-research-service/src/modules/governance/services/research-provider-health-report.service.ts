import { Injectable } from '@nestjs/common';

import { SearchProviderRepository } from '../../search/repositories/search-provider.repository';
import { SearchProviderHealthService } from '../../search/services/search-provider-health.service';
import { toProviderHealthRow } from '../utilities/provider-health.utility';
import type { ProviderHealthReport } from '../types/research-governance.types';

/**
 * What each search provider has done since this process started: the same
 * counters and breaker the search path decides with. History over days is in
 * Prometheus and the Grafana research dashboard, not here.
 */
@Injectable()
export class ResearchProviderHealthReportService {
  private readonly startedAt = new Date(Date.now() - Math.round(process.uptime() * 1000));

  constructor(
    private readonly providers: SearchProviderRepository,
    private readonly health: SearchProviderHealthService,
  ) {}

  async report(): Promise<ProviderHealthReport> {
    const rows = await this.providers.list();
    const counters = new Map(Object.entries(this.health.snapshotCounters()));
    return {
      since: this.startedAt.toISOString(),
      providers: rows.map((provider) =>
        toProviderHealthRow(provider, counters.get(provider.name), this.health.isOpen(provider.id)),
      ),
    };
  }
}
