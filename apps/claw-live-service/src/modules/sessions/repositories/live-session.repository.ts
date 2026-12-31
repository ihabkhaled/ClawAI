import { and, or } from '@prisma/orm-postgres/orm-client';
import { requireRow } from '@claw/shared-utilities';
import { Injectable } from '@nestjs/common';

import {
  type LiveCapability,
  type LiveMode,
  LiveSessionState,
  type LiveViewerSession,
  type LiveViewerSessionCreateInput,
} from '../../../generated/prisma';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import {
  LIVE_OPEN_SESSION_STATES,
  LIVE_SESSION_LOCK_PREFIX,
} from '../constants/live-session.constants';
import type { LiveHeartbeatWrite, LiveRunAccrualView } from '../types/live-session.types';

/** LiveViewerSession rows. Every user-facing read carries the owner in its WHERE clause. */
@Injectable()
export class LiveSessionRepository {
  constructor(private readonly prisma: PrismaService) {}

  create(data: LiveViewerSessionCreateInput): Promise<LiveViewerSession> {
    return this.prisma.orm.public.LiveViewerSession.create(data);
  }

  /**
   * Creates the session only while the user has fewer than `maxOpen` open ones. The count and the
   * insert run one at a time per user, across replicas; null means the limit was reached.
   */
  createWithinLimit(
    data: LiveViewerSessionCreateInput,
    maxOpen: number,
  ): Promise<LiveViewerSession | null> {
    return this.prisma.transaction(async (tx) => {
      await tx.execute(
        tx.raw
          .sql`SELECT pg_advisory_xact_lock(hashtextextended(${`${LIVE_SESSION_LOCK_PREFIX}${data.userId}`}, 0))`
          .affectedCount()
          .build(),
      );
      const open = (
        await tx.orm.public.LiveViewerSession.where({ userId: data.userId })
          .where((session) => session.state.in([...LIVE_OPEN_SESSION_STATES]))
          .aggregate((agg) => ({ total: agg.count() }))
      ).total;
      return open >= maxOpen ? null : tx.orm.public.LiveViewerSession.create(data);
    });
  }

  /**
   * True while this viewer's watch of the stream is still running: an analysed session of theirs sent a
   * heartbeat since `since`. A reload has just closed it, so a closed one counts too.
   */
  async isStillWatching(userId: string, streamId: string, since: Date): Promise<boolean> {
    const found = await this.prisma.orm.public.LiveViewerSession.where({ userId, streamId })
      .where((session) => and(session.runId.isNotNull(), session.lastHeartbeatAt.gte(since)))
      .select('id')
      .first();
    return found !== null;
  }

  findOwned(sessionId: string, userId: string): Promise<LiveViewerSession | null> {
    return this.prisma.orm.public.LiveViewerSession.where({ id: sessionId, userId }).first();
  }

  findById(sessionId: string): Promise<LiveViewerSession | null> {
    return this.prisma.orm.public.LiveViewerSession.where({ id: sessionId }).first();
  }

  async findStreamCapability(streamId: string): Promise<LiveCapability | null> {
    const stream = await this.prisma.orm.public.LiveStream.where({ id: streamId })
      .select('capability')
      .first();
    return stream?.capability ?? null;
  }

  countOpen(userId: string): Promise<number> {
    return this.prisma.orm.public.LiveViewerSession.where({ userId })
      .where((session) => session.state.in([...LIVE_OPEN_SESSION_STATES]))
      .aggregate((agg) => ({ total: agg.count() }))
      .then(({ total }) => total);
  }

  findRun(runId: string): Promise<LiveRunAccrualView | null> {
    return this.prisma.orm.public.LiveProcessingRun.where({ id: runId })
      .select(
        'status',
        'failureCode',
        'lastWorkAt',
        'workingSince',
        'leaseExpiresAt',
        'startedAt',
        'processedMediaSeconds',
      )
      .first();
  }

  /** Applies a heartbeat, fenced on the state it was computed from. False when the state moved. */
  async recordHeartbeat(sessionId: string, write: LiveHeartbeatWrite): Promise<boolean> {
    const result = await this.prisma.orm.public.LiveViewerSession.where({
      id: sessionId,
      state: write.expectedState,
    })
      .with((query) =>
        write.media ? query.where({ accruedMediaSeconds: write.media.from }) : query,
      )
      .updateAndCount((session, { fns }) => ({
        state: write.state,
        lastHeartbeatAt: write.lastHeartbeatAt,
        lastPlaybackAt: write.lastPlaybackAt,
        ...(write.pendingIncrement > 0
          ? { pendingSeconds: fns.add(session.pendingSeconds, write.pendingIncrement) }
          : {}),
        ...(write.media ? { accruedMediaSeconds: write.media.to } : {}),
      }));
    return result === 1;
  }

  /** Moves a summary's processed media into pendingSeconds, fenced on what was already accrued. */
  async accrueSummaryMedia(
    sessionId: string,
    media: { from: number; to: number },
  ): Promise<boolean> {
    const result = await this.prisma.orm.public.LiveViewerSession.where({
      id: sessionId,
      summary: true,
      accruedMediaSeconds: media.from,
    }).updateAndCount((session, { fns }) => ({
      accruedMediaSeconds: media.to,
      pendingSeconds: fns.add(session.pendingSeconds, media.to - media.from),
    }));
    return result === 1;
  }

  /** Liveness only (no state, no accrual) — used when the fenced write lost a race. */
  async touch(sessionId: string, at: Date, playbackAt: bigint): Promise<void> {
    await this.prisma.orm.public.LiveViewerSession.where({ id: sessionId })
      .where((session) => session.state.neq(LiveSessionState.DETACHED))
      .updateAndCount({ lastHeartbeatAt: at, lastPlaybackAt: playbackAt });
  }

  async approve(sessionId: string, at: Date, cap: bigint | null, resume: boolean): Promise<void> {
    await this.prisma.orm.public.LiveViewerSession.where({ id: sessionId })
      .where((session) =>
        session.state.notIn([LiveSessionState.DETACHED, LiveSessionState.UNSUPPORTED]),
      )
      .updateAndCount({
        paidApprovedAt: at,
        spendingCapMicroUsd: cap,
        ...(resume ? { state: LiveSessionState.ACTIVE } : {}),
      });
  }

  async updateLanguage(sessionId: string, language: string): Promise<void> {
    requireRow(
      await this.prisma.orm.public.LiveViewerSession.where({ id: sessionId }).updateFirst({
        language,
      }),
      'LiveViewerSession',
    );
  }

  async switchRun(sessionId: string, mode: LiveMode, runId: string): Promise<void> {
    requireRow(
      await this.prisma.orm.public.LiveViewerSession.where({ id: sessionId }).updateFirst({
        mode,
        runId,
        accruedMediaSeconds: 0,
      }),
      'LiveViewerSession',
    );
  }

  /** The one winning closer gets true; a second close (reaper, beacon, DELETE) is a no-op. */
  async markDetached(sessionId: string, at: Date): Promise<boolean> {
    const result = await this.prisma.orm.public.LiveViewerSession.where({ id: sessionId })
      .where((session) => session.state.neq(LiveSessionState.DETACHED))
      .updateAndCount({ state: LiveSessionState.DETACHED, detachedAt: at });
    return result === 1;
  }

  /** Open sessions with a run whose last heartbeat (or start, before any) is older than `before`. */
  async findStale(before: Date, limit: number): Promise<LiveViewerSession[]> {
    return this.prisma.orm.public.LiveViewerSession.where((session) =>
      and(
        session.state.in([...LIVE_OPEN_SESSION_STATES]),
        session.runId.isNotNull(),
        or(
          session.lastHeartbeatAt.lt(before),
          and(session.lastHeartbeatAt.isNull(), session.startedAt.lt(before)),
        ),
      ),
    )
      .limit(limit)
      .all();
  }
}
