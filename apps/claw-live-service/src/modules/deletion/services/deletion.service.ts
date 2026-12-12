import { randomUUID } from 'node:crypto';

import {
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import type Redis from 'ioredis';

import { LiveHistoryErrorCode } from '../../../common/enums/live-history-error-code.enum';
import { LiveSessionState } from '../../../generated/prisma';
import { LIVE_REDIS_CLIENT } from '../../../infrastructure/redis/constants/redis.constants';
import { HIGHLIGHT_USER_PURGE_PORT } from '../../highlights/contracts/constants/highlight-tokens.constants';
import type { HighlightUserPurgePort } from '../../highlights/contracts/ports/highlight-user-purge.port';
import {
  DELETED_ACCOUNT_PLACEHOLDER_PREFIX,
  OWN_STREAM_BATCH,
  OWN_STREAM_MAX_BATCHES,
  REPLAY_KEY_PREFIX,
} from '../constants/deletion.constants';
import { DeletionRepository } from '../repositories/deletion.repository';
import { userDeletedEventSchema } from '../schemas/user-deleted-event.schema';
import { userRedisKeys } from '../utilities/user-redis-keys.utility';
import type { DeletionResult, DeletionScope, DeletionSummary } from '../types/deletion.types';

@Injectable()
export class DeletionService {
  private readonly logger = new Logger(DeletionService.name);

  constructor(
    private readonly repository: DeletionRepository,
    @Inject(LIVE_REDIS_CLIENT) private readonly redis: Redis,
    /** Highlight Studio's purge (retention provides it). Absent until that package lands. */
    @Optional()
    @Inject(HIGHLIGHT_USER_PURGE_PORT)
    private readonly highlightPurge?: HighlightUserPurgePort,
  ) {}

  /** `DELETE /history`: every detached session; sessions still attached are skipped and counted. */
  async deleteAllHistory(userId: string): Promise<DeletionSummary> {
    return this.run({ userId, includeActive: false, purgeBillingState: false });
  }

  /** `DELETE /history/:sessionId`: 404 for a stranger's id, 409 while a viewer is still attached. */
  async deleteSession(userId: string, sessionId: string): Promise<DeletionSummary> {
    const session = await this.repository.findOwnedSession(userId, sessionId);
    if (session === null) throw new NotFoundException(LiveHistoryErrorCode.SESSION_NOT_FOUND);
    if (session.state !== LiveSessionState.DETACHED) {
      throw new ConflictException(LiveHistoryErrorCode.SESSION_ACTIVE);
    }
    const summary = await this.run({
      userId,
      sessionId,
      includeActive: false,
      purgeBillingState: false,
    });
    // The session became active between the check and the delete: nothing was removed.
    if (summary.sessionsDeleted === 0) {
      throw new ConflictException(LiveHistoryErrorCode.SESSION_ACTIVE);
    }
    return summary;
  }

  /**
   * `user.deleted`: the same path for every session, attached or not, plus the billing grace state.
   * Usage months, charges and provider costs are financial records and stay. Running it again finds
   * nothing, so a redelivered event is harmless. The log carries the event id, never the account id.
   *
   * Highlight Studio's data is purged by the same handler (never a second subscriber: every
   * subscriber of one pattern shares one queue, so a second handler would get about half of the
   * events). Live's deletion is committed first; an absent purge port changes nothing; a purge that
   * throws fails the event after Live's work is done, so the broker redelivers it and both halves
   * run again.
   */
  async handleUserDeleted(rawEvent: unknown): Promise<void> {
    const parsed = userDeletedEventSchema.safeParse(rawEvent);
    if (!parsed.success) throw new Error('Invalid user deletion event');
    const summary = await this.run({
      userId: parsed.data.userId,
      includeActive: true,
      purgeBillingState: true,
    });
    this.logger.log(
      `handleUserDeleted: event=${parsed.data.eventId} sessions=${String(summary.sessionsDeleted)} runs=${String(summary.runsDeleted)}`,
    );
    await this.removeAccountRemains(parsed.data.userId, parsed.data.eventId);
    await this.purgeHighlights(parsed.data.userId, parsed.data.eventId);
  }

  /**
   * What the session deletion leaves of an account: its own streams and runs, its metering rows
   * (anonymised, never kept under the user id) and its Redis counters. Bounded, idempotent, and a
   * database failure is thrown so the broker delivers the event again.
   */
  private async removeAccountRemains(userId: string, eventId: string): Promise<void> {
    await this.repository.anonymiseAccountRecords(
      userId,
      `${DELETED_ACCOUNT_PLACEHOLDER_PREFIX}${randomUUID()}`,
    );
    let streams = 0;
    for (let batch = 0; batch < OWN_STREAM_MAX_BATCHES; batch += 1) {
      const removed = await this.repository.deleteOwnStreams(userId, OWN_STREAM_BATCH);
      streams += removed;
      if (removed < OWN_STREAM_BATCH) break;
    }
    await this.clearUserKeys(userId);
    this.logger.log(`handleUserDeleted: event=${eventId} streams=${String(streams)}`);
  }

  /** Counters expire by themselves, so a Redis failure is logged and does not fail the event. */
  private async clearUserKeys(userId: string): Promise<void> {
    try {
      await this.redis.del(...userRedisKeys(userId, new Date()));
    } catch {
      this.logger.warn('clearUserKeys: could not delete the account counters');
    }
  }

  private async purgeHighlights(userId: string, eventId: string): Promise<void> {
    if (this.highlightPurge === undefined) return;
    try {
      await this.highlightPurge.purgeUser(userId);
    } catch {
      this.logger.error(`handleUserDeleted: highlight purge failed event=${eventId}`);
      throw new Error('Highlight purge failed');
    }
  }

  /** Orphan sweep (see ORPHAN_SWEEP_INTERVAL_MS). Returns how many runs were tombstoned. */
  async sweepOrphanRuns(limit: number): Promise<number> {
    const tombstonedRunIds = await this.repository.sweepOrphanRuns(limit);
    await this.clearReplayBuffers({ sessionsDeleted: 0, skippedActive: 0, tombstonedRunIds });
    return tombstonedRunIds.length;
  }

  private async run(scope: DeletionScope): Promise<DeletionSummary> {
    const result = await this.repository.deleteForScope(scope);
    await this.clearReplayBuffers(result);
    return {
      sessionsDeleted: result.sessionsDeleted,
      skippedActive: result.skippedActive,
      runsDeleted: result.tombstonedRunIds.length,
    };
  }

  /** After commit. A failure here only leaves a buffer that expires on its own, so it is logged, not thrown. */
  private async clearReplayBuffers(result: DeletionResult): Promise<void> {
    if (result.tombstonedRunIds.length === 0) return;
    try {
      await this.redis.del(
        ...result.tombstonedRunIds.map((runId) => `${REPLAY_KEY_PREFIX}${runId}`),
      );
    } catch {
      this.logger.warn('clearReplayBuffers: could not delete replay buffers');
    }
  }
}
