import { and } from '@prisma/orm-postgres/orm-client';
import { Injectable } from '@nestjs/common';

import { LiveOwedOutcome, LiveRunStatus, LiveSessionState } from '../../../generated/prisma';
import type { PrismaSession } from '../../../generated/prisma/client';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import {
  PRIVATE_ACCESS_SCOPE_PREFIX,
  SUMMARY_ACCESS_SCOPE_PREFIX,
} from '../../sources/constants/sources.constants';
import { RUN_STATUSES_FINISHED, RUN_STATUSES_IN_USE } from '../constants/deletion.constants';
import type { DeletionResult, DeletionScope } from '../types/deletion.types';

@Injectable()
export class DeletionRepository {
  constructor(private readonly prisma: PrismaService) {}

  findOwnedSession(
    userId: string,
    sessionId: string,
  ): Promise<{ id: string; state: LiveSessionState } | null> {
    return this.prisma.orm.public.LiveViewerSession.where({ id: sessionId, userId })
      .select('id', 'state')
      .first();
  }

  /**
   * Architecture section 8, in ONE transaction: the user's sessions (coverage and enhancements cascade),
   * then every run they referenced that no worker uses and no other viewer's coverage still points at.
   * LiveUsageCharge, LiveUsageMonth and LiveProviderCost rows are never touched.
   */
  deleteForScope(scope: DeletionScope): Promise<DeletionResult> {
    return this.prisma.transaction(async (tx) => {
      const sessions = await tx.orm.public.LiveViewerSession.where({ userId: scope.userId })
        .with((query) =>
          scope.sessionId === undefined ? query : query.where({ id: scope.sessionId }),
        )
        .with((query) =>
          scope.includeActive ? query : query.where({ state: LiveSessionState.DETACHED }),
        )
        .select('id', 'runId')
        .all();
      const sessionIds = sessions.map((session) => session.id);
      const skippedActive = scope.includeActive
        ? 0
        : (
            await tx.orm.public.LiveViewerSession.where({ userId: scope.userId })
              .where((session) => session.state.neq(LiveSessionState.DETACHED))
              .with((query) =>
                scope.sessionId === undefined ? query : query.where({ id: scope.sessionId }),
              )
              .aggregate((agg) => ({ total: agg.count() }))
          ).total;
      const coverage = await tx.orm.public.LiveSessionCoverage.where((interval) =>
        interval.sessionId.in(sessionIds),
      )
        .select('runId')
        .distinct('runId')
        .all();
      const runIds = new Set<string>(coverage.map((row) => row.runId));
      for (const session of sessions) {
        if (session.runId !== null) runIds.add(session.runId);
      }
      await tx.orm.public.LiveViewerSession.where((session) =>
        session.id.in(sessionIds),
      ).deleteAndCount();
      if (scope.purgeBillingState) {
        await tx.orm.public.LiveBillingState.where({ userId: scope.userId }).deleteAndCount();
        // The account is gone: there is no wallet left to collect from. Deleting history alone
        // keeps what is owed.
        await tx.orm.public.LiveOwedCharge.where({
          userId: scope.userId,
          settledAt: null,
        }).updateAndCount({ settledAt: new Date(), outcome: LiveOwedOutcome.WAIVED });
      }
      const tombstonedRunIds: string[] = [];
      for (const runId of runIds) {
        if (await this.tombstoneRunIfOrphaned(tx, runId)) tombstonedRunIds.push(runId);
      }
      return { sessionsDeleted: sessionIds.length, skippedActive, tombstonedRunIds };
    });
  }

  /**
   * What is left of a deleted account's metering, in ONE transaction. Nothing here is content: the
   * free-seconds counters go, the ledger rows (`LiveUsageCharge`, `LiveOwedCharge`) keep their amounts
   * and lose the user and the session (replaced by `placeholder`, a random id nothing maps back), and
   * an administrator's id is taken off the policy versions and the settings it changed. An owed charge still open is
   * closed first by `deleteForScope` (WAIVED: there is no wallet left to collect from), so none
   * vanishes unrecorded. A second run matches nothing.
   */
  async anonymiseAccountRecords(userId: string, placeholder: string): Promise<void> {
    await this.prisma.transaction(async (tx) => {
      await tx.orm.public.LiveUsageMonth.where({ userId }).deleteAndCount();
      await tx.orm.public.LiveBillingState.where({ userId }).deleteAndCount();
      await tx.orm.public.LiveUsageCharge.where({ userId }).updateAndCount({
        userId: placeholder,
        sessionId: null,
      });
      await tx.orm.public.LiveOwedCharge.where({ userId }).updateAndCount({
        userId: placeholder,
        sessionId: null,
      });
      await tx.orm.public.LivePolicyVersion.where({ createdBy: userId }).updateAndCount({
        createdBy: null,
      });
      await tx.orm.public.TunableSetting.where({ updatedByUserId: userId }).updateAndCount({
        updatedByUserId: null,
      });
      await tx.orm.public.TunableSettingHistory.where({ actorUserId: userId }).updateAndCount({
        actorUserId: null,
      });
    });
  }

  /**
   * The user's own streams (`PRIVATE:<id>` and `SUMMARY:<id>` scopes: they hold the pasted link, which
   * may carry a token, and the title) with their runs, whose rows cascade. Only a stream no viewer is
   * attached to and no worker still uses; the rest is the next event's. Returns how many it removed.
   */
  async deleteOwnStreams(userId: string, limit: number): Promise<number> {
    return this.prisma.transaction(async (tx) => {
      const streams = await tx.orm.public.LiveStream.where((stream) =>
        and(
          stream.accessScope.in([
            `${PRIVATE_ACCESS_SCOPE_PREFIX}${userId}`,
            `${SUMMARY_ACCESS_SCOPE_PREFIX}${userId}`,
          ]),
          stream.sessions.none(),
          stream.runs.none((run) => run.status.in(RUN_STATUSES_IN_USE)),
        ),
      )
        .select('id')
        .include('runs', (runs) => runs.select('id'))
        .limit(limit)
        .all();
      if (streams.length === 0) return 0;
      const runIds = streams.flatMap((owned) => owned.runs.map((run) => run.id));
      // Translations keep a plain run id, so no cascade reaches them.
      await tx.orm.public.LiveTranslation.where((translation) =>
        translation.runId.in(runIds),
      ).deleteAndCount();
      await tx.orm.public.LiveRunTombstone.createAndCount(
        runIds.map((runId) => ({ runId })),
        { onConflict: 'skip' },
      );
      const count = await tx.orm.public.LiveStream.where((stream) =>
        stream.id.in(streams.map((owned) => owned.id)),
      ).deleteAndCount();
      return count;
    });
  }

  /** Finished runs no session references any more; each is tombstoned in its own transaction. */
  async sweepOrphanRuns(limit: number): Promise<string[]> {
    const candidates = await this.prisma.orm.public.LiveProcessingRun.where((run) =>
      and(run.status.in(RUN_STATUSES_FINISHED), run.sessions.none()),
    )
      .select('id')
      .orderBy((run) => run.updatedAt.asc())
      .limit(limit)
      .all();
    const tombstoned: string[] = [];
    for (const { id } of candidates) {
      const removed = await this.prisma.transaction((tx) => this.tombstoneRunIfOrphaned(tx, id));
      if (removed) tombstoned.push(id);
    }
    return tombstoned;
  }

  /** Removes a finished run's content when no one's coverage references it. True when it did. */
  private async tombstoneRunIfOrphaned(tx: PrismaSession, runId: string): Promise<boolean> {
    const remaining = (
      await tx.orm.public.LiveSessionCoverage.where({ runId }).aggregate((agg) => ({
        total: agg.count(),
      }))
    ).total;
    if (remaining > 0) return false;
    // The conditional update is the claim: a run a worker still uses, or one already deleted, matches nothing.
    const claimed = await tx.orm.public.LiveProcessingRun.where({ id: runId })
      .where((run) => run.status.notIn([...RUN_STATUSES_IN_USE, LiveRunStatus.DELETED]))
      .updateAndCount({ status: LiveRunStatus.DELETED, activeKey: null });
    if (claimed === 0) return false;
    await tx.orm.public.LiveTranslation.where({ runId }).deleteAndCount();
    await tx.orm.public.LiveFeedEvent.where({ runId }).deleteAndCount();
    await tx.orm.public.LiveTranscriptSegment.where({ runId }).deleteAndCount();
    await tx.orm.public.LiveMemorySnapshot.where({ runId }).deleteAndCount();
    await tx.orm.public.LiveRunTombstone.createAndCount([{ runId }], { onConflict: 'skip' });
    return true;
  }
}
