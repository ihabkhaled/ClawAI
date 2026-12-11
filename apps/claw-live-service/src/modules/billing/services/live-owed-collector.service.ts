import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';

import { currentRoleRunsLiveLoops } from '../../../common/utilities/live-role.utility';
import {
  LIVE_OWED_COLLECT_BATCH,
  LIVE_OWED_COLLECT_INTERVAL_MS,
  LIVE_OWED_FORGIVE_AFTER_DAYS,
  LIVE_OWED_RETRY_DELAYS_MS,
} from '../constants/live-billing.constants';
import { LiveOwedCollectManager } from '../managers/live-owed-collect.manager';
import { LiveOwedChargeRepository } from '../repositories/live-owed-charge.repository';
import { owedCollectableAfter, owedForgivableUpTo } from '../utilities/live-owed.utility';

/**
 * Every minute, in the roles that hold the money (`api` and `all`): forgives the owed charges that
 * are 30 days old, then tries each younger one that is due. The rows live in the database, so a
 * restart or a shorter outage only delays them. Two replicas are safe: each attempt is claimed on
 * the row first.
 */
@Injectable()
export class LiveOwedCollectorService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(LiveOwedCollectorService.name);
  private timer: NodeJS.Timeout | undefined;
  private running = false;

  constructor(
    private readonly owed: LiveOwedChargeRepository,
    private readonly collector: LiveOwedCollectManager,
  ) {}

  onModuleInit(): void {
    if (!currentRoleRunsLiveLoops()) {
      this.logger.log('The owed charge collector is off: this LIVE_ROLE holds no money');
      return;
    }
    this.timer = setInterval(() => void this.tick(), LIVE_OWED_COLLECT_INTERVAL_MS);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    clearInterval(this.timer);
    this.timer = undefined;
  }

  /** One pass; returns how many rows were attempted. */
  async tick(now = new Date()): Promise<number> {
    if (this.running) return 0;
    this.running = true;
    let attempted = 0;
    try {
      await this.forgiveExpired(now);
      const young = owedCollectableAfter(now);
      for (const row of await this.owed.findDue(now, young, LIVE_OWED_COLLECT_BATCH)) {
        const step = Math.min(row.attempts, LIVE_OWED_RETRY_DELAYS_MS.length - 1);
        const delay = LIVE_OWED_RETRY_DELAYS_MS.at(step) ?? LIVE_OWED_COLLECT_INTERVAL_MS;
        if (!(await this.owed.claim(row, new Date(now.getTime() + delay)))) continue;
        attempted += 1;
        try {
          await this.collector.collect(row, now);
        } catch (error: unknown) {
          const reason = error instanceof Error ? error.name : 'unknown error';
          this.logger.warn(`still owed chargeKey=${row.chargeKey}: ${reason}`);
        }
      }
    } catch (error: unknown) {
      const reason = error instanceof Error ? error.name : 'unknown error';
      this.logger.warn(`owed charge pass failed: ${reason}`);
    } finally {
      this.running = false;
    }
    return attempted;
  }

  /** The log carries a count only: no user, session, key or amount. */
  private async forgiveExpired(now: Date): Promise<void> {
    const count = await this.owed.forgive(owedForgivableUpTo(now), now);
    if (count === 0) return;
    this.logger.warn(
      `forgave uncollected charges olderThanDays=${String(LIVE_OWED_FORGIVE_AFTER_DAYS)} count=${String(count)}`,
    );
  }
}
