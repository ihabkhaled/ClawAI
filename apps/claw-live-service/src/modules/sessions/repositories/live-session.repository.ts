import { Injectable } from '@nestjs/common';

import {
  type LiveCapability,
  type LiveMode,
  LiveSessionState,
  type LiveViewerSession,
  type Prisma,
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

  create(data: Prisma.LiveViewerSessionUncheckedCreateInput): Promise<LiveViewerSession> {
    return this.prisma.liveViewerSession.create({ data });
  }

  /**
   * Creates the session only while the user has fewer than `maxOpen` open ones. The count and the
   * insert run one at a time per user, across replicas; null means the limit was reached.
   */
  createWithinLimit(
    data: Prisma.LiveViewerSessionUncheckedCreateInput,
    maxOpen: number,
  ): Promise<LiveViewerSession | null> {
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`${LIVE_SESSION_LOCK_PREFIX}${data.userId}`}, 0))`;
      const open = await tx.liveViewerSession.count({
        where: { userId: data.userId, state: { in: [...LIVE_OPEN_SESSION_STATES] } },
      });
      return open >= maxOpen ? null : tx.liveViewerSession.create({ data });
    });
  }

  /**
   * True while this viewer's watch of the stream is still running: an analysed session of theirs sent a
   * heartbeat since `since`. A reload has just closed it, so a closed one counts too.
   */
  async isStillWatching(userId: string, streamId: string, since: Date): Promise<boolean> {
    const found = await this.prisma.liveViewerSession.findFirst({
      where: { userId, streamId, runId: { not: null }, lastHeartbeatAt: { gte: since } },
      select: { id: true },
    });
    return found !== null;
  }

  findOwned(sessionId: string, userId: string): Promise<LiveViewerSession | null> {
    return this.prisma.liveViewerSession.findFirst({ where: { id: sessionId, userId } });
  }

  findById(sessionId: string): Promise<LiveViewerSession | null> {
    return this.prisma.liveViewerSession.findUnique({ where: { id: sessionId } });
  }

  async findStreamCapability(streamId: string): Promise<LiveCapability | null> {
    const stream = await this.prisma.liveStream.findUnique({
      where: { id: streamId },
      select: { capability: true },
    });
    return stream?.capability ?? null;
  }

  countOpen(userId: string): Promise<number> {
    return this.prisma.liveViewerSession.count({
      where: { userId, state: { in: [...LIVE_OPEN_SESSION_STATES] } },
    });
  }

  findRun(runId: string): Promise<LiveRunAccrualView | null> {
    return this.prisma.liveProcessingRun.findUnique({
      where: { id: runId },
      select: {
        status: true,
        failureCode: true,
        lastWorkAt: true,
        workingSince: true,
        leaseExpiresAt: true,
        startedAt: true,
        processedMediaSeconds: true,
      },
    });
  }

  /** Applies a heartbeat, fenced on the state it was computed from. False when the state moved. */
  async recordHeartbeat(sessionId: string, write: LiveHeartbeatWrite): Promise<boolean> {
    const result = await this.prisma.liveViewerSession.updateMany({
      // A summary's media accrual is also fenced on what was already accrued, so two heartbeats
      // racing on the same progress can never bill it twice.
      where: {
        id: sessionId,
        state: write.expectedState,
        ...(write.media ? { accruedMediaSeconds: write.media.from } : {}),
      },
      data: {
        state: write.state,
        lastHeartbeatAt: write.lastHeartbeatAt,
        lastPlaybackAt: write.lastPlaybackAt,
        ...(write.pendingIncrement > 0
          ? { pendingSeconds: { increment: write.pendingIncrement } }
          : {}),
        ...(write.media ? { accruedMediaSeconds: write.media.to } : {}),
      },
    });
    return result.count === 1;
  }

  /** Moves a summary's processed media into pendingSeconds, fenced on what was already accrued. */
  async accrueSummaryMedia(
    sessionId: string,
    media: { from: number; to: number },
  ): Promise<boolean> {
    const result = await this.prisma.liveViewerSession.updateMany({
      where: { id: sessionId, summary: true, accruedMediaSeconds: media.from },
      data: {
        accruedMediaSeconds: media.to,
        pendingSeconds: { increment: media.to - media.from },
      },
    });
    return result.count === 1;
  }

  /** Liveness only (no state, no accrual) — used when the fenced write lost a race. */
  async touch(sessionId: string, at: Date, playbackAt: bigint): Promise<void> {
    await this.prisma.liveViewerSession.updateMany({
      where: { id: sessionId, state: { not: LiveSessionState.DETACHED } },
      data: { lastHeartbeatAt: at, lastPlaybackAt: playbackAt },
    });
  }

  async approve(sessionId: string, at: Date, cap: bigint | null, resume: boolean): Promise<void> {
    await this.prisma.liveViewerSession.updateMany({
      where: {
        id: sessionId,
        state: { notIn: [LiveSessionState.DETACHED, LiveSessionState.UNSUPPORTED] },
      },
      data: {
        paidApprovedAt: at,
        spendingCapMicroUsd: cap,
        ...(resume ? { state: LiveSessionState.ACTIVE } : {}),
      },
    });
  }

  async updateLanguage(sessionId: string, language: string): Promise<void> {
    await this.prisma.liveViewerSession.update({ where: { id: sessionId }, data: { language } });
  }

  async switchRun(sessionId: string, mode: LiveMode, runId: string): Promise<void> {
    await this.prisma.liveViewerSession.update({
      where: { id: sessionId },
      // The billed media count belongs to the old run (summaries never switch; this is a backstop).
      // Seconds still pending (billing could not settle them yet) stay owed by the session.
      data: { mode, runId, accruedMediaSeconds: 0 },
    });
  }

  /** The one winning closer gets true; a second close (reaper, beacon, DELETE) is a no-op. */
  async markDetached(sessionId: string, at: Date): Promise<boolean> {
    const result = await this.prisma.liveViewerSession.updateMany({
      where: { id: sessionId, state: { not: LiveSessionState.DETACHED } },
      data: { state: LiveSessionState.DETACHED, detachedAt: at },
    });
    return result.count === 1;
  }

  /** Open sessions with a run whose last heartbeat (or start, before any) is older than `before`. */
  findStale(before: Date, limit: number): Promise<LiveViewerSession[]> {
    return this.prisma.liveViewerSession.findMany({
      where: {
        state: { in: [...LIVE_OPEN_SESSION_STATES] },
        runId: { not: null },
        OR: [
          { lastHeartbeatAt: { lt: before } },
          { lastHeartbeatAt: null, startedAt: { lt: before } },
        ],
      },
      take: limit,
    });
  }
}
