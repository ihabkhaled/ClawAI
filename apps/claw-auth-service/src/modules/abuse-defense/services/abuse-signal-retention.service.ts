import { Injectable, Logger } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { randomUUID } from 'node:crypto';

import { RedisService } from '../../../infrastructure/redis/redis.service';
import {
  ABUSE_RETENTION_BATCH_SIZE,
  ABUSE_RETENTION_INTERVAL_MS,
  ABUSE_RETENTION_LOCK_KEY,
  ABUSE_RETENTION_LOCK_TTL_SECONDS,
  ABUSE_RETENTION_MAX_BATCHES,
  MS_PER_DAY,
} from '../constants/abuse-defense.constants';
import { AbuseSignalRepository } from '../repositories/abuse-signal.repository';
import { AbuseSettingsService } from './abuse-settings.service';

/**
 * Deletes stored abuse signal buckets older than `security.abuse.signalRetentionDays` (ADR-233).
 *
 * `abuse_signals` takes one row a minute per (account, code) while a flood lasts, so without this it
 * only ever grows. A suspension keeps its own evidence counts in `abuse_suspensions`, which this job
 * never touches. 0 days means "keep for ever" and the job then does nothing.
 *
 * Bounded twice: a fixed batch size and a fixed number of batches per run (the next run carries
 * on), and one replica at a time through a Redis lock. If Redis is down the run is skipped, never
 * run unlocked.
 */
@Injectable()
export class AbuseSignalRetentionService {
  private readonly logger = new Logger(AbuseSignalRetentionService.name);

  constructor(
    private readonly redis: RedisService,
    private readonly settings: AbuseSettingsService,
    private readonly signals: AbuseSignalRepository,
  ) {}

  @Interval(ABUSE_RETENTION_INTERVAL_MS)
  async run(): Promise<void> {
    const ownerToken = randomUUID();
    let acquired = false;
    try {
      acquired = await this.redis.acquireLock(
        ABUSE_RETENTION_LOCK_KEY,
        ownerToken,
        ABUSE_RETENTION_LOCK_TTL_SECONDS,
      );
      if (!acquired) {
        return;
      }
      const deleted = await this.sweep(new Date());
      if (deleted > 0) {
        this.logger.log(`run: deleted ${String(deleted)} expired abuse signal bucket(s)`);
      }
    } catch (error) {
      this.logger.error(`run: failed - ${(error as Error).message}`);
    } finally {
      if (acquired) {
        await this.redis.releaseLock(ABUSE_RETENTION_LOCK_KEY, ownerToken).catch(() => false);
      }
    }
  }

  /** One bounded pass. Returns how many buckets it deleted; 0 when retention is off (0 days). */
  async sweep(now: Date): Promise<number> {
    const retentionDays = await this.settings.signalRetentionDays();
    if (retentionDays === 0) {
      return 0;
    }
    const cutoff = new Date(now.getTime() - retentionDays * MS_PER_DAY);
    let deleted = 0;
    for (let batch = 0; batch < ABUSE_RETENTION_MAX_BATCHES; batch += 1) {
      const removed = await this.signals.deleteOlderThan(cutoff, ABUSE_RETENTION_BATCH_SIZE);
      deleted += removed;
      if (removed < ABUSE_RETENTION_BATCH_SIZE) {
        break;
      }
    }
    return deleted;
  }
}
