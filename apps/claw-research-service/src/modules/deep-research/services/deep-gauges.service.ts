import { Injectable, Logger, OnModuleInit, Optional } from '@nestjs/common';
import { CachedSettingsReader } from '@claw/shared-settings';

import { ResearchMetricsService } from '../../metrics/services/research-metrics.service';
import {
  DEEP_GAUGES_MAX_AGE_MS,
  DEEP_GAUGES_MS_PER_HOUR,
  DEEP_GAUGES_MS_PER_MINUTE,
  DEEP_GAUGES_RATIO_DAYS,
} from '../constants/deep-gauges.constants';
import { DEEP_DASHBOARD_MS_PER_DAY } from '../constants/deep-dashboard.constants';
import { ResearchJobDashboardRepository } from '../repositories/research-job-dashboard.repository';
import { ResearchJobGaugesRepository } from '../repositories/research-job-gauges.repository';
import { readDeepAlertThresholds } from '../utilities/deep-alert-thresholds.utility';
import { renderGauges, secondsSince } from '../utilities/deep-gauges.utility';
import { endedShares, foldStatusCounts, ratio } from '../utilities/deep-dashboard.utility';
import type { DeepGaugeAlertCounts, DeepGaugeSnapshot } from '../types/deep-dashboard.types';

/**
 * The Deep research gauges on research-service's `/api/v1/metrics`. The scrape is synchronous, so the section
 * serves the last snapshot and starts a refresh when it is older than `DEEP_GAUGES_MAX_AGE_MS` (one read at a
 * time). A failed read keeps the last values and sets `claw_research_deep_gauges_ok` to 0 after the first miss.
 */
@Injectable()
export class DeepGaugesService implements OnModuleInit {
  private readonly logger = new Logger(DeepGaugesService.name);
  private snapshot: DeepGaugeSnapshot | null = null;
  private readAt = 0;
  private reading = false;
  private failed = false;

  constructor(
    private readonly metrics: ResearchMetricsService,
    private readonly dashboard: ResearchJobDashboardRepository,
    private readonly gauges: ResearchJobGaugesRepository,
    @Optional() private readonly settings?: CachedSettingsReader,
  ) {}

  onModuleInit(): void {
    this.metrics.registerSection(() => this.render());
  }

  render(now: number = Date.now()): string {
    if (!this.reading && now - this.readAt >= DEEP_GAUGES_MAX_AGE_MS) {
      void this.refresh(new Date(now));
    }
    if (this.snapshot === null && !this.failed) {
      return '';
    }
    return renderGauges(this.failed ? null : this.snapshot);
  }

  async refresh(now: Date): Promise<void> {
    this.reading = true;
    this.readAt = now.getTime();
    try {
      this.snapshot = await this.read(now);
      this.failed = false;
    } catch (error: unknown) {
      this.failed = true;
      this.logger.warn(
        `deep gauges unreadable (${error instanceof Error ? error.name : 'unknown'})`,
      );
    } finally {
      this.reading = false;
    }
  }

  /** The per-job alerts, at the thresholds the admin holds now. */
  private async alertCounts(now: Date): Promise<DeepGaugeAlertCounts> {
    const limits = readDeepAlertThresholds(this.settings);
    const since = new Date(now.getTime() - limits.windowHours * DEEP_GAUGES_MS_PER_HOUR);
    const cutoff = new Date(now.getTime() - limits.stuckAfterMinutes * DEEP_GAUGES_MS_PER_MINUTE);
    const [stuckJobs, overspentJobs, underSuccessLineJobs, platformFaultRefunds] =
      await Promise.all([
        this.gauges.stuckJobs(cutoff),
        this.gauges.overspentJobs(since, limits.overspendTolerancePercent),
        this.gauges.underSuccessLine(since, limits.successLinePercent),
        this.gauges.platformFaultRefunds(since),
      ]);
    return { stuckJobs, overspentJobs, underSuccessLineJobs, platformFaultRefunds };
  }

  private async read(now: Date): Promise<DeepGaugeSnapshot> {
    const from = new Date(now.getTime() - DEEP_GAUGES_RATIO_DAYS * DEEP_DASHBOARD_MS_PER_DAY);
    const [queue, due, unsettled, unknownRule, providers, size, coverage, grouped] =
      await Promise.all([
        this.dashboard.queue(),
        this.gauges.oldestDueSince(now),
        this.gauges.oldestUnsettledSince(),
        this.gauges.unknownPriceRule(),
        this.gauges.providersOutOfCredit(),
        this.gauges.databaseSizeBytes(),
        this.dashboard.coverage(from),
        this.dashboard.statusByPlan(from),
      ]);
    const folded = foldStatusCounts(grouped);
    const delivered = folded.byStatus.COMPLETED + folded.byStatus.COMPLETED_PARTIAL;
    return {
      waiting: queue.queued,
      running: queue.running,
      writing: queue.writing,
      oldestQueuedSeconds: secondsSince(queue.oldestQueuedAt, now),
      oldestDueSeconds: secondsSince(due, now),
      oldestUnsettledSeconds: secondsSince(unsettled, now),
      unknownPriceRule: unknownRule,
      providersOutOfCredit: providers,
      databaseSizeBytes: size,
      pagesAttempted7d: coverage.pagesAttempted,
      searchesSent7d: coverage.searchesSent,
      jobsEnded7d: delivered + folded.byStatus.FAILED,
      k1PageSuccess7d: ratio(coverage.pagesRead, coverage.pagesAttempted),
      k2SearchSuccess7d: ratio(coverage.searchesAnswered, coverage.searchesSent),
      k3JobSuccess7d: endedShares(folded.byStatus).k3,
      ...(await this.alertCounts(now)),
    };
  }
}
