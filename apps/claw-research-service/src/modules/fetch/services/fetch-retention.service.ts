import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';

import { CachedSettingsReader } from '@claw/shared-settings';

import { describeErrorForLog } from '../../../common/utilities/describe-fetch-failure.utility';
import { currentRoleRunsApiLoops } from '../../../common/utilities/research-role.utility';
import { MS_PER_DAY } from '../../governance/constants/research-governance.constants';
import { researchSettingsRegistry } from '../../tunable-settings/settings/research.settings';
import { FetchJobRepository } from '../repositories/fetch-job.repository';
import { PageCacheRepository } from '../repositories/page-cache.repository';
import type { FetchRetentionResult } from '../types/fetch-retention.types';

/**
 * Keeps `page_cache` and `fetch_jobs` from growing for ever. Runs in the API role only (the worker never sweeps),
 * once after boot and then every `research.fetchRetentionIntervalMs`, deleting small batches so no lock is long.
 *
 * - Pages: only rows that EXPIRED more than `pageCacheRetentionDays` ago. An expired row is never served
 *   (`FetchService` reads a row only while it is fresh), so nothing can notice the deletion.
 * - Fetch records: rows that started more than `fetchJobRetentionDays` ago. Nothing else in the schema points at
 *   either table (no foreign key, no relation); saved reports and evidence keep their own copy of the text. The only
 *   readers are the user's own fetch history and job-by-id, which answer not found once a record is gone.
 *
 * Each table gets at most `fetchRetentionMaxRowsPerSweep` rows per run; a backlog is worked off over several runs.
 * Idempotent: several API replicas or a doubled tick only delete rows the other one has not yet.
 */
@Injectable()
export class FetchRetentionService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(FetchRetentionService.name);
  private timer: NodeJS.Timeout | null = null;
  private stopped = false;

  constructor(
    private readonly pageCache: PageCacheRepository,
    private readonly fetchJobs: FetchJobRepository,
    private readonly settings: CachedSettingsReader,
  ) {}

  onModuleInit(): void {
    if (!currentRoleRunsApiLoops()) {
      return;
    }
    this.schedule(0);
  }

  onModuleDestroy(): void {
    this.stopped = true;
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }

  async sweep(now: Date = new Date()): Promise<FetchRetentionResult> {
    const { settings } = researchSettingsRegistry;
    const batch = this.settings.get(settings.fetchRetentionBatchSize);
    const cap = this.settings.get(settings.fetchRetentionMaxRowsPerSweep);
    const pageCutoff = new Date(
      now.getTime() - this.settings.get(settings.pageCacheRetentionDays) * MS_PER_DAY,
    );
    const jobCutoff = new Date(
      now.getTime() - this.settings.get(settings.fetchJobRetentionDays) * MS_PER_DAY,
    );

    const pageCacheDeleted = await this.drain(cap, batch, (limit) =>
      this.pageCache.deleteExpiredBatch(pageCutoff, limit),
    );
    const fetchJobsDeleted = await this.drain(cap, batch, (limit) =>
      this.fetchJobs.deleteStartedBeforeBatch(jobCutoff, limit),
    );
    this.logger.log(
      `research.fetch.retention.swept pageCache=${String(pageCacheDeleted)} fetchJobs=${String(fetchJobsDeleted)}`,
    );
    return { pageCacheDeleted, fetchJobsDeleted };
  }

  /** Runs batches until one comes back short or `cap` rows are gone. */
  private async drain(
    cap: number,
    batch: number,
    step: (limit: number) => Promise<number>,
  ): Promise<number> {
    let total = 0;
    while (total < cap) {
      const limit = Math.min(batch, cap - total);
      const deleted = await step(limit);
      total += deleted;
      if (deleted < limit) {
        break;
      }
    }
    return total;
  }

  private schedule(delayMs: number): void {
    if (this.stopped) {
      return;
    }
    this.timer = setTimeout(() => void this.tick(), delayMs);
    this.timer.unref();
  }

  private async tick(): Promise<void> {
    try {
      await this.sweep();
    } catch (error) {
      this.logger.warn(`research.fetch.retention.sweep_failed: ${describeErrorForLog(error)}`);
    }
    this.schedule(this.settings.get(researchSettingsRegistry.settings.fetchRetentionIntervalMs));
  }
}
