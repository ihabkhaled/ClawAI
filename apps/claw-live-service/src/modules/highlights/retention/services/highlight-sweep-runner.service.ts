import { randomUUID } from 'node:crypto';

import { Inject, Injectable, Logger } from '@nestjs/common';
import type Redis from 'ioredis';

import { LIVE_REDIS_CLIENT } from '../../../../infrastructure/redis/constants/redis.constants';
import { LIVE_LOCK_RELEASE_SCRIPT } from '../../../sessions/constants/live-session.constants';
import { HIGHLIGHT_POLICY_PORT } from '../../contracts/constants/highlight-tokens.constants';
import type { HighlightPolicyPort } from '../../contracts/ports/highlight-policy.port';
import { HIGHLIGHT_SWEEP_LOCK_TTL_MS } from '../constants/highlight-retention.constants';
import type {
  HighlightRetentionCutoffs,
  HighlightSweepStep,
} from '../types/highlight-retention.types';
import { highlightRetentionCutoffs } from '../utilities/highlight-cutoffs.utility';

/** What both sweepers share: one replica at a time, isolated steps and the active retention. */
@Injectable()
export class HighlightSweepRunnerService {
  private readonly logger = new Logger(HighlightSweepRunnerService.name);

  constructor(
    @Inject(LIVE_REDIS_CLIENT) private readonly redis: Redis,
    @Inject(HIGHLIGHT_POLICY_PORT) private readonly policy: HighlightPolicyPort,
  ) {}

  /** Retention follows the ACTIVE policy. */
  async cutoffs(now: Date): Promise<HighlightRetentionCutoffs> {
    try {
      const { config } = await this.policy.active();
      return highlightRetentionCutoffs(now, config);
    } catch {
      this.logger.warn('the policy cannot be read: only explicitly expired files are removed');
      return highlightRetentionCutoffs(now, null);
    }
  }

  /** Runs the steps while holding `lockKey`; one failing step never stops the others. */
  async runLocked(lockKey: string, steps: readonly HighlightSweepStep[]): Promise<number> {
    const token = randomUUID();
    try {
      const locked = await this.redis.set(lockKey, token, 'PX', HIGHLIGHT_SWEEP_LOCK_TTL_MS, 'NX');
      if (locked !== 'OK') return 0;
      try {
        return await this.runSteps(steps);
      } finally {
        await this.redis.eval(LIVE_LOCK_RELEASE_SCRIPT, 1, lockKey, token);
      }
    } catch {
      this.logger.warn(`sweep ${lockKey} did not run`);
      return 0;
    }
  }

  private async runSteps(steps: readonly HighlightSweepStep[]): Promise<number> {
    let total = 0;
    for (const step of steps) {
      try {
        const done = await step.run();
        if (done > 0) this.logger.log(`sweep ${step.name}: ${String(done)}`);
        total += done;
      } catch {
        this.logger.warn(`sweep step ${step.name} failed`);
      }
    }
    return total;
  }
}
