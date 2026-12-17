import { Injectable, Logger } from '@nestjs/common';
import { type MetricCounter, type MetricHistogram, MetricsRegistry } from '@claw/shared-utilities';

import {
  MS_PER_SECOND,
  RESEARCH_DEEP_JOBS_METRIC,
  RESEARCH_DEEP_PAGES_METRIC,
  RESEARCH_DEEP_SEARCHES_METRIC,
  RESEARCH_DEPTH_LIMITED_METRIC,
  RESEARCH_FETCH_DURATION_METRIC,
  RESEARCH_FETCH_METRIC,
  RESEARCH_PLATFORM_CALLS_METRIC,
  RESEARCH_PROVIDER_CALLS_METRIC,
  RESEARCH_PROVIDER_LATENCY_METRIC,
  RESEARCH_RUN_DURATION_METRIC,
  RESEARCH_RUNS_METRIC,
  RESEARCH_SPEND_METRIC,
  RESEARCH_UNITS_METRIC,
} from '../constants/research-metrics.constants';
import {
  DeepResearchJobOutcome,
  DeepResearchMeasure,
  ResearchCallOutcome,
  ResearchFetchOutcome,
  type ResearchRunMetricOutcome,
} from '../enums/research-metric-outcome.enum';
import type { SearchProviderRunStatus } from '../../../common/enums/search-provider-run-status.enum';
import type { ResearchDepthLimitReason } from '../../governance/enums/research-depth-limit-reason.enum';
import type { ResearchSpendKind } from '../../governance/enums/research-spend-kind.enum';

/**
 * research-service's metrics, scraped at `GET /api/v1/metrics` (internal only).
 * Recording never throws; an unknown label value is counted as `other`.
 */
@Injectable()
export class ResearchMetricsService {
  private readonly logger = new Logger(ResearchMetricsService.name);
  private readonly sections: Array<() => string> = [];
  private readonly registry = new MetricsRegistry();
  private readonly providerCalls: MetricCounter = this.registry.counter(
    RESEARCH_PROVIDER_CALLS_METRIC,
  );
  private readonly providerLatency: MetricHistogram = this.registry.histogram(
    RESEARCH_PROVIDER_LATENCY_METRIC,
  );
  private readonly platformCalls: MetricCounter = this.registry.counter(
    RESEARCH_PLATFORM_CALLS_METRIC,
  );
  private readonly fetches: MetricCounter = this.registry.counter(RESEARCH_FETCH_METRIC);
  private readonly fetchDuration: MetricHistogram = this.registry.histogram(
    RESEARCH_FETCH_DURATION_METRIC,
  );
  private readonly runs: MetricCounter = this.registry.counter(RESEARCH_RUNS_METRIC);
  private readonly runDuration: MetricHistogram = this.registry.histogram(
    RESEARCH_RUN_DURATION_METRIC,
  );
  private readonly depthLimited: MetricCounter = this.registry.counter(
    RESEARCH_DEPTH_LIMITED_METRIC,
  );
  private readonly units: MetricCounter = this.registry.counter(RESEARCH_UNITS_METRIC);
  private readonly spend: MetricCounter = this.registry.counter(RESEARCH_SPEND_METRIC);
  private readonly deepPages: MetricCounter = this.registry.counter(RESEARCH_DEEP_PAGES_METRIC);
  private readonly deepSearches: MetricCounter = this.registry.counter(
    RESEARCH_DEEP_SEARCHES_METRIC,
  );
  private readonly deepJobs: MetricCounter = this.registry.counter(RESEARCH_DEEP_JOBS_METRIC);

  /** A skipped provider (open breaker, plan refusal) made no call, so it has no latency. */
  recordProviderCall(
    providerKind: string,
    outcome: SearchProviderRunStatus,
    latencyMs: number,
  ): void {
    this.providerCalls.inc({ provider: providerKind, outcome });
    if (latencyMs > 0) {
      this.providerLatency.observe({ provider: providerKind }, latencyMs / MS_PER_SECOND);
    }
  }

  recordPlatformCall(apiKind: string, ok: boolean): void {
    this.platformCalls.inc({
      api: apiKind,
      outcome: ok ? ResearchCallOutcome.OK : ResearchCallOutcome.FAILED,
    });
  }

  recordFetch(outcome: ResearchFetchOutcome, strategy: string | null, latencyMs: number): void {
    const label = strategy ?? 'none';
    this.fetches.inc({ outcome, strategy: label });
    if (outcome === ResearchFetchOutcome.SERVED) {
      this.fetchDuration.observe({ strategy: label }, latencyMs / MS_PER_SECOND);
    }
  }

  recordRun(
    workflow: string,
    outcome: ResearchRunMetricOutcome,
    depth: number | null,
    elapsedMs: number,
  ): void {
    const label = depth === null ? 'none' : String(depth);
    this.runs.inc({ workflow, outcome, depth: label });
    this.runDuration.observe({ depth: label }, elapsedMs / MS_PER_SECOND);
  }

  recordDepthLimited(reason: ResearchDepthLimitReason): void {
    this.depthLimited.inc({ reason });
  }

  recordUnits(kind: ResearchSpendKind, units: number, costMicroUsd: number): void {
    this.units.inc({ kind }, units);
    this.spend.inc({ kind }, costMicroUsd);
  }

  /** K1: page reads of a Deep research job that gave text, and that did not. Counts only. */
  recordDeepPages(read: number, failed: number): void {
    this.deepPages.inc({ outcome: DeepResearchMeasure.OK }, read);
    this.deepPages.inc({ outcome: DeepResearchMeasure.FAILED }, failed);
  }

  /** K2: result-page requests of a Deep research job that were answered, and that were not. */
  recordDeepSearches(answered: number, failed: number): void {
    this.deepSearches.inc({ outcome: DeepResearchMeasure.OK }, answered);
    this.deepSearches.inc({ outcome: DeepResearchMeasure.FAILED }, failed);
  }

  /** K3: how one Deep research job ended. */
  recordDeepJob(outcome: DeepResearchJobOutcome): void {
    this.deepJobs.inc({ outcome });
  }

  /**
   * Another module adds its series to this endpoint (the settings registry's `claw_research_settings_*`). A
   * section that throws is skipped and logged, so one broken section never blanks the scrape.
   */
  registerSection(render: () => string): void {
    this.sections.push(render);
  }

  render(): string {
    return `${this.registry.render()}${this.renderSections()}`;
  }

  private renderSections(): string {
    return this.sections
      .map((render) => {
        try {
          return render();
        } catch (error: unknown) {
          this.logger.warn(
            `render: a section is unavailable - ${error instanceof Error ? error.message : 'unknown error'}`,
          );
          return '';
        }
      })
      .join('');
  }
}
