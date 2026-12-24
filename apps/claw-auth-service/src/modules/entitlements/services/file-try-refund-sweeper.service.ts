import { Injectable, Logger } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { randomUUID } from 'node:crypto';
import { CachedSettingsReader } from '@claw/shared-settings';
import { parseFileHoldKey } from '@claw/shared-types';

import { RedisService } from '../../../infrastructure/redis/redis.service';
import { FILE_HOLD_MS_PER_SECOND } from '../../quota/constants/file-quota.constants';
import { FeatureUsageRepository } from '../../quota/repositories/feature-usage.repository';
import { FileTryRefundState } from '../../quota/enums/file-try-refund-state.enum';
import { fileQuotaSettingDefinitions } from '../../quota/settings/file-quota.settings';
import {
  FILE_TRY_REFUND_LOCK_KEY,
  FILE_TRY_REFUND_LOCK_TTL_SECONDS,
  FILE_TRY_REFUND_SWEEP_INTERVAL_MS,
} from '../constants/file-try-refund.constants';
import { type PendingTurn } from '../types/file-try-refund.types';
import { FileTryRefundService } from './file-try-refund.service';

/**
 * The durable half of the refund of a failed file try (ADR-319). A try whose end was our fault is marked PENDING
 * when its slot is released; chat asks for the refund at once to be able to say so, and this job finishes any
 * try nobody asked about (a turn cut off, a refund call that failed, a credit hold that was still open). It stops
 * at the attempt limit and says so in the log. Several replicas are safe: one takes the lock, and the refund
 * itself moves money once.
 */
@Injectable()
export class FileTryRefundSweeperService {
  private readonly logger = new Logger(FileTryRefundSweeperService.name);

  constructor(
    private readonly redis: RedisService,
    private readonly usage: FeatureUsageRepository,
    private readonly refunds: FileTryRefundService,
    private readonly tunables: CachedSettingsReader,
  ) {}

  @Interval(FILE_TRY_REFUND_SWEEP_INTERVAL_MS)
  async sweep(): Promise<void> {
    const owner = randomUUID();
    let acquired = false;
    try {
      acquired = await this.redis.acquireLock(
        FILE_TRY_REFUND_LOCK_KEY,
        owner,
        FILE_TRY_REFUND_LOCK_TTL_SECONDS,
      );
      if (!acquired) return;
      await this.refundPending();
    } catch (error) {
      this.logger.error(`sweep: failed — ${(error as Error).message}`);
    } finally {
      if (acquired) {
        await this.redis.releaseLock(FILE_TRY_REFUND_LOCK_KEY, owner).catch(() => false);
      }
    }
  }

  /** Public so a test, or an admin tool, can run one pass. Returns the number of turns it settled. */
  async refundPending(): Promise<number> {
    const maxAttempts = this.tunables.get(fileQuotaSettingDefinitions.fileTryRefundMaxAttempts);
    const pending = await this.usage.findPendingTryRefunds({
      releasedBefore: new Date(
        Date.now() -
          this.tunables.get(fileQuotaSettingDefinitions.fileTryRefundDelaySeconds) *
            FILE_HOLD_MS_PER_SECOND,
      ),
      maxAttempts,
      limit: this.tunables.get(fileQuotaSettingDefinitions.fileTryRefundSweepBatch),
    });
    const turns = new Map<string, PendingTurn>();
    const foreign: string[] = [];
    for (const hold of pending) {
      const turn = parseFileHoldKey(hold.requestId);
      if (turn === null) {
        // Not the slot of a chat turn (a retry of a job, a translation): no charge names it, so it owes nothing.
        foreign.push(hold.id);
        continue;
      }
      const key = `${hold.userId}:${turn.userMessageId}:${String(turn.regenerateCounter)}`;
      const entry = turns.get(key) ?? { userId: hold.userId, ids: [], attempts: 0, turn };
      entry.ids.push(hold.id);
      entry.attempts = Math.max(entry.attempts, hold.tryRefundAttempts);
      turns.set(key, entry);
    }
    if (foreign.length > 0) {
      await this.usage.setTryRefundState(foreign, FileTryRefundState.NOT_OWED);
    }
    let settled = 0;
    for (const { userId, ids, attempts, turn } of turns.values()) {
      try {
        const answer = await this.refunds.refundTurn(userId, turn, { settled: true });
        if (answer.state === 'PENDING') {
          await this.countAttempt(ids, attempts, maxAttempts, userId, turn.userMessageId);
        } else {
          settled += 1;
        }
      } catch (error) {
        this.logger.error(
          `refundPending: user=${userId} turn=${turn.userMessageId} failed — ${(error as Error).message}`,
        );
        await this.countAttempt(ids, attempts, maxAttempts, userId, turn.userMessageId);
      }
    }
    return settled;
  }

  private async countAttempt(
    ids: readonly string[],
    attempts: number,
    maxAttempts: number,
    userId: string,
    turnMessageId: string,
  ): Promise<void> {
    await this.usage.countTryRefundAttempt(ids);
    if (attempts + 1 >= maxAttempts) {
      this.logger.error(
        `refundPending: gave up after ${String(maxAttempts)} attempts user=${userId} turn=${turnMessageId}; the tokens of this try need a person`,
      );
    }
  }
}
