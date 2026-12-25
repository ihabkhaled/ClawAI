import { Injectable } from '@nestjs/common';

import {
  type Prisma,
  type VideoProject,
  VideoProjectStatus,
  VideoProjectStep,
  type VideoShot,
  VideoShotKind,
  VideoShotStatus,
} from '../../../generated/prisma';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import {
  ACCOUNT_DELETION_BATCH_SIZE,
  ACCOUNT_DELETION_MAX_BATCHES,
} from '../../account-deletion/constants/account-deletion.constants';
import type { PurgeOutcome } from '../../account-deletion/types/account-deletion.types';
import { purgeInBatches } from '../../account-deletion/utilities/purge-in-batches.utility';
import {
  SHOTS_IN_ORDER,
  VIDEO_PROJECT_LEASABLE_STATUSES,
  VIDEO_SHOT_KEPT_STATUSES,
} from '../constants/video-project.constants';
import type { VideoProjectExport } from '../types/video-project.types';
import type {
  NewProject,
  ProjectOutcome,
  ShotChange,
  ShotStored,
  StartLimits,
  StartOutcome,
  VideoProjectStore,
  VideoProjectWithShots,
} from '../types/video-project-store.types';
import { buildVideoProjectExport } from '../utilities/video-project-export.utility';
import { leaseExpiry } from '../utilities/video-project-lease.utility';
import { shotStatusesThatMoveTo } from '../utilities/video-project-transitions.utility';

@Injectable()
export class VideoProjectRepository implements VideoProjectStore {
  constructor(private readonly prisma: PrismaService) {}

  /** A second create with the same user and key returns the first project (a double tap). */
  async create(data: NewProject): Promise<VideoProjectWithShots> {
    const key = data.idempotencyKey ?? null;
    const existing = key === null ? null : await this.findByKey(data.userId, key);
    if (existing !== null) {
      return existing;
    }
    try {
      return await this.prisma.videoProject.create({
        data: {
          userId: data.userId,
          workspaceId: data.workspaceId ?? null,
          threadId: data.threadId ?? null,
          messageId: data.messageId ?? null,
          assistantMessageId: data.assistantMessageId ?? null,
          idempotencyKey: key,
          kind: data.kind,
          spec: data.spec as Prisma.InputJsonValue,
          shape: data.shape,
          height: data.height,
          fps: data.fps,
          targetSeconds: data.targetSeconds,
          language: data.language ?? null,
          quotedMicroUsd: data.quotedMicroUsd,
          quoteExpiresAt: data.quoteExpiresAt,
          title: data.title ?? null,
          captions: data.captions ?? false,
          retryOfId: data.retryOfId ?? null,
          payer: data.payer ?? null,
          endCard: data.endCard ?? false,
          shots: {
            create: data.shots.map((shot) => ({
              ...(shot.reused === undefined
                ? {}
                : {
                    status: VideoShotStatus.SETTLED,
                    outputFileId: shot.reused.outputFileId,
                    outputBytes: shot.reused.outputBytes,
                    outputMs: shot.reused.outputMs,
                    keepUntil: shot.reused.keepUntil,
                  }),
              userId: data.userId,
              sceneId: shot.sceneId,
              position: shot.position,
              kind: shot.kind,
              provider: shot.provider ?? null,
              model: shot.model ?? null,
              priceKey: shot.priceKey ?? null,
              seconds: shot.seconds,
              height: shot.height ?? null,
              prompt: shot.prompt ?? null,
              referenceFileIds: shot.referenceFileIds ?? [],
              quotedMicroUsd: shot.quotedMicroUsd,
            })),
          },
        },
        include: SHOTS_IN_ORDER,
      });
    } catch (error: unknown) {
      const winner = key === null ? null : await this.findByKey(data.userId, key);
      // No row won the race: the failure itself goes on to the caller.
      return winner ?? Promise.reject(error);
    }
  }

  async findByKey(userId: string, key: string): Promise<VideoProjectWithShots | null> {
    return this.prisma.videoProject.findUnique({
      where: { userId_idempotencyKey: { userId, idempotencyKey: key } },
      include: SHOTS_IN_ORDER,
    });
  }

  /** A stranger's id reads as missing (null), the same as an id that does not exist. */
  async findByIdForUser(id: string, userId: string): Promise<VideoProjectWithShots | null> {
    return this.prisma.videoProject.findFirst({
      where: { id, userId },
      include: SHOTS_IN_ORDER,
    });
  }

  async findById(id: string): Promise<VideoProjectWithShots | null> {
    return this.prisma.videoProject.findUnique({ where: { id }, include: SHOTS_IN_ORDER });
  }

  async listForUser(userId: string, take: number, afterId?: string): Promise<VideoProject[]> {
    return this.prisma.videoProject.findMany({
      where: { userId },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take,
      ...(afterId === undefined ? {} : { cursor: { id: afterId }, skip: 1 }),
    });
  }

  /**
   * DRAFT to QUEUED, only while the quote is still valid; a second Start changes nothing. The two per-user limits
   * are counted again here under one lock per user, so videos started at the same moment cannot all pass them.
   */
  confirmStart(id: string, userId: string, now: Date, limits: StartLimits): Promise<StartOutcome> {
    const draft = { id, userId, status: VideoProjectStatus.DRAFT, quoteExpiresAt: { gt: now } };
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`video-start:${userId}`}, 0))`;
      const project = await tx.videoProject.findFirst({ where: draft, select: { payer: true } });
      if (project === null) return 'unchanged';
      const active = await tx.videoProject.count({ where: this.activeOf(userId) });
      if (active >= limits.perUserAtOnce) return 'busy';
      if (project.payer === 'PLAN_FREE_COUNT') {
        const used = await tx.videoProject.count({
          where: this.freeOf(userId, limits.freeSince),
        });
        if (used >= limits.freePerMonth) return 'freeUsed';
      }
      await tx.videoProject.updateMany({
        where: draft,
        data: { status: VideoProjectStatus.QUEUED, confirmedAt: now },
      });
      return 'started';
    });
  }

  /** One writer at a time: succeeds when nobody holds the lease, it ran out, or the caller holds it. */
  async claimLease(id: string, owner: string, now: Date, ttlSeconds: number): Promise<boolean> {
    const result = await this.prisma.videoProject.updateMany({
      where: {
        id,
        status: { in: [...VIDEO_PROJECT_LEASABLE_STATUSES] },
        OR: [{ leaseOwner: null }, { leaseExpiresAt: { lte: now } }, { leaseOwner: owner }],
      },
      data: {
        leaseOwner: owner,
        leaseExpiresAt: leaseExpiry(now, ttlSeconds),
        status: VideoProjectStatus.RUNNING,
        resumeCount: { increment: 1 },
      },
    });
    if (result.count === 0) {
      return false;
    }
    await this.prisma.videoProject.updateMany({
      where: { id, startedAt: null },
      data: { startedAt: now },
    });
    return true;
  }

  async renewLease(id: string, owner: string, now: Date, ttlSeconds: number): Promise<boolean> {
    const result = await this.prisma.videoProject.updateMany({
      where: { id, leaseOwner: owner, leaseExpiresAt: { gt: now } },
      data: { leaseExpiresAt: leaseExpiry(now, ttlSeconds) },
    });
    return result.count > 0;
  }

  async releaseLease(id: string, owner: string): Promise<void> {
    await this.prisma.videoProject.updateMany({
      where: { id, leaseOwner: owner },
      data: { leaseOwner: null, leaseExpiresAt: null },
    });
  }

  /** Saves the step reached. Only the live lease holder, and only one step forward from `from`. */
  async advanceStep(
    id: string,
    owner: string,
    now: Date,
    from: VideoProjectStep,
    to: VideoProjectStep,
  ): Promise<boolean> {
    const result = await this.prisma.videoProject.updateMany({
      where: { id, leaseOwner: owner, leaseExpiresAt: { gt: now }, step: from },
      data: { step: to },
    });
    return result.count > 0;
  }

  /** Ends a RUNNING project and frees the lease. Never revives a finished one. */
  async finish(id: string, owner: string, now: Date, outcome: ProjectOutcome): Promise<boolean> {
    const result = await this.prisma.videoProject.updateMany({
      where: { id, leaseOwner: owner, status: VideoProjectStatus.RUNNING },
      data: {
        status: outcome.status,
        errorCode: outcome.errorCode ?? null,
        errorMessage: outcome.errorMessage ?? null,
        outputFileId: outcome.outputFileId ?? null,
        outputMs: outcome.outputMs ?? null,
        shotsKeepUntil: outcome.shotsKeepUntil ?? null,
        completedAt: now,
        leaseOwner: null,
        leaseExpiresAt: null,
      },
    });
    return result.count > 0;
  }

  /** A draft stops at once; a queued or running job is told to stop and its worker winds it down. */
  async requestStop(id: string, userId: string, now: Date): Promise<boolean> {
    const draft = await this.prisma.videoProject.updateMany({
      where: { id, userId, status: VideoProjectStatus.DRAFT },
      data: { status: VideoProjectStatus.STOPPED, completedAt: now },
    });
    if (draft.count > 0) {
      return true;
    }
    const active = await this.prisma.videoProject.updateMany({
      where: {
        id,
        userId,
        status: { in: [...VIDEO_PROJECT_LEASABLE_STATUSES] },
        stopRequestedAt: null,
      },
      data: { stopRequestedAt: now },
    });
    if (active.count > 0) {
      return true;
    }
    const already = await this.prisma.videoProject.findFirst({
      where: {
        id,
        userId,
        status: { in: [...VIDEO_PROJECT_LEASABLE_STATUSES] },
        stopRequestedAt: { not: null },
      },
      select: { id: true },
    });
    return already !== null;
  }

  async findNeedingWorker(now: Date, take: number): Promise<VideoProjectWithShots[]> {
    return this.prisma.videoProject.findMany({
      where: {
        status: { in: [...VIDEO_PROJECT_LEASABLE_STATUSES] },
        OR: [{ leaseExpiresAt: null }, { leaseExpiresAt: { lte: now } }],
      },
      orderBy: { createdAt: 'asc' },
      take,
      include: SHOTS_IN_ORDER,
    });
  }

  async incrementAssembleAttempts(id: string): Promise<void> {
    await this.prisma.videoProject.update({
      where: { id },
      data: { assembleAttempts: { increment: 1 } },
    });
  }

  async addPlatformCost(id: string, microUsd: number): Promise<void> {
    await this.prisma.videoProject.update({
      where: { id },
      data: { platformCostMicroUsd: { increment: microUsd } },
    });
  }

  /** Books one refund, once. A second call finds the reason already set and changes nothing. */
  async recordRefund(id: string, refundMicroUsd: number, reason: string): Promise<boolean> {
    const result = await this.prisma.videoProject.updateMany({
      where: { id, refundReason: null },
      data: { refundedMicroUsd: refundMicroUsd, refundReason: reason },
    });
    return result.count > 0;
  }

  async takeHold(
    shotId: string,
    reservationId: string,
    holdExpiresAt: Date,
    quotedMicroUsd: number,
  ): Promise<boolean> {
    return this.moveShot(shotId, VideoShotStatus.HELD, {
      holdReservationId: reservationId,
      holdExpiresAt,
      quotedMicroUsd,
    });
  }

  /** vendorCalledAt is written BEFORE the vendor call, so a restart knows a call may have been made. */
  async markRunning(shotId: string, now: Date): Promise<boolean> {
    return this.moveShot(shotId, VideoShotStatus.RUNNING, {
      vendorCalledAt: now,
      attempts: { increment: 1 },
    });
  }

  async setProviderOperation(shotId: string, operationId: string): Promise<boolean> {
    const result = await this.prisma.videoShot.updateMany({
      where: { id: shotId, status: VideoShotStatus.RUNNING },
      data: { providerOperationId: operationId },
    });
    return result.count > 0;
  }

  async setHold(shotId: string, reservationId: string): Promise<boolean> {
    const result = await this.prisma.videoShot.updateMany({
      where: { id: shotId, status: VideoShotStatus.RUNNING },
      data: { holdReservationId: reservationId },
    });
    return result.count > 0;
  }

  async markStored(shotId: string, stored: ShotStored): Promise<boolean> {
    return this.moveShot(shotId, VideoShotStatus.STORED, stored);
  }

  /** The hold is released by the caller; the row forgets it. */
  async markFailed(shotId: string, errorCode: string): Promise<boolean> {
    return this.moveShot(shotId, VideoShotStatus.FAILED, {
      errorCode,
      holdReservationId: null,
      holdExpiresAt: null,
    });
  }

  /** FAILED back to PENDING as a counted remake, only below the cap. */
  async remake(shotId: string, maxRemakes: number): Promise<boolean> {
    const result = await this.prisma.videoShot.updateMany({
      where: { id: shotId, status: VideoShotStatus.FAILED, remakes: { lt: maxRemakes } },
      data: {
        status: VideoShotStatus.PENDING,
        remakes: { increment: 1 },
        errorCode: null,
        providerOperationId: null,
        vendorCalledAt: null,
      },
    });
    return result.count > 0;
  }

  async skip(shotId: string, errorCode?: string | null): Promise<boolean> {
    return this.moveShot(shotId, VideoShotStatus.SKIPPED, {
      holdReservationId: null,
      holdExpiresAt: null,
      ...(errorCode === undefined ? {} : { errorCode }),
    });
  }

  /** The hold of a stored shot ran out before it was booked; a new one replaces it. */
  async reserveAgain(shotId: string, reservationId: string, holdExpiresAt: Date): Promise<boolean> {
    const result = await this.prisma.videoShot.updateMany({
      where: { id: shotId, status: VideoShotStatus.STORED },
      data: { holdReservationId: reservationId, holdExpiresAt },
    });
    return result.count > 0;
  }

  /**
   * STORED to SETTLED and the project total, in one transaction. The shot update only matches a
   * STORED row, so the same step twice books the money once.
   */
  async settleShot(
    shotId: string,
    projectId: string,
    chargedMicroUsd: number,
    vendorCostMicroUsd: number,
  ): Promise<boolean> {
    return this.prisma.$transaction(async (tx) => {
      const moved = await tx.videoShot.updateMany({
        where: { id: shotId, projectId, status: VideoShotStatus.STORED },
        data: {
          status: VideoShotStatus.SETTLED,
          chargedMicroUsd,
          vendorCostMicroUsd,
          holdReservationId: null,
          holdExpiresAt: null,
        },
      });
      if (moved.count === 0) {
        return false;
      }
      await tx.videoProject.update({
        where: { id: projectId },
        data: { chargedMicroUsd: { increment: chargedMicroUsd } },
      });
      return true;
    });
  }

  // -- The runner (every paid step holds and settles on its own; the project keeps the payer and the cost book) ---------------------------------

  async setOutput(id: string, owner: string, fileId: string, ms: number | null): Promise<boolean> {
    const result = await this.prisma.videoProject.updateMany({
      where: { id, leaseOwner: owner, status: VideoProjectStatus.RUNNING },
      data: { outputFileId: fileId, outputMs: ms },
    });
    return result.count > 0;
  }

  /** A draft nobody started and nobody paid for: closed so it is not listed forever. */
  async closeExpiredDraft(id: string, now: Date): Promise<boolean> {
    const result = await this.prisma.videoProject.updateMany({
      where: { id, status: VideoProjectStatus.DRAFT },
      data: { status: VideoProjectStatus.STOPPED, completedAt: now, errorCode: 'EXPIRED' },
    });
    return result.count > 0;
  }

  async findExpiredDrafts(cutoff: Date, take: number): Promise<VideoProject[]> {
    return this.prisma.videoProject.findMany({
      where: { status: VideoProjectStatus.DRAFT, quoteExpiresAt: { lt: cutoff } },
      orderBy: { quoteExpiresAt: 'asc' },
      take,
    });
  }

  async countActiveForUser(userId: string): Promise<number> {
    return this.prisma.videoProject.count({ where: this.activeOf(userId) });
  }

  /** Free monthly videos this user has used since a moment: delivered or still in the making. A failed or stopped one gives its place back. */
  async countFreeSince(userId: string, since: Date): Promise<number> {
    return this.prisma.videoProject.count({ where: this.freeOf(userId, since) });
  }

  private activeOf(userId: string): Prisma.VideoProjectWhereInput {
    return { userId, status: { in: [...VIDEO_PROJECT_LEASABLE_STATUSES] } };
  }

  private freeOf(userId: string, since: Date): Prisma.VideoProjectWhereInput {
    return {
      userId,
      payer: 'PLAN_FREE_COUNT',
      createdAt: { gte: since },
      status: {
        in: [VideoProjectStatus.QUEUED, VideoProjectStatus.RUNNING, VideoProjectStatus.COMPLETED],
      },
    };
  }

  async countQueued(): Promise<number> {
    return this.prisma.videoProject.count({ where: { status: VideoProjectStatus.QUEUED } });
  }

  /** 1 is next: the projects confirmed before this one that are still waiting for a worker. */
  async queuePositionOf(id: string, confirmedAt: Date): Promise<number> {
    const ahead = await this.prisma.videoProject.count({
      where: {
        status: VideoProjectStatus.QUEUED,
        id: { not: id },
        confirmedAt: { lt: confirmedAt },
      },
    });
    return ahead + 1;
  }

  /**
   * What the platform spent today on video it did not charge: repeats, dearer fallback vendors, lost in-flight
   * shots, and the whole vendor cost of the free monthly videos. The daily platform cap reads this.
   */
  async platformSpendMicroSince(since: Date): Promise<number> {
    const [booked, free] = await Promise.all([
      this.prisma.videoProject.aggregate({
        _sum: { platformCostMicroUsd: true },
        where: { createdAt: { gte: since } },
      }),
      this.prisma.videoProject.aggregate({
        _sum: { vendorCostMicroUsd: true },
        where: { createdAt: { gte: since }, payer: 'PLAN_FREE_COUNT' },
      }),
    ]);
    return (booked._sum.platformCostMicroUsd ?? 0) + (free._sum.vendorCostMicroUsd ?? 0);
  }

  /** Filmed shots that were sent to one vendor since a moment: the vendor's own daily limit. */
  async countVendorShotsSince(provider: string, since: Date): Promise<number> {
    return this.prisma.videoShot.count({
      where: {
        provider,
        kind: VideoShotKind.FILMED,
        vendorCalledAt: { gte: since },
      },
    });
  }

  async addVendorCost(id: string, microUsd: number): Promise<void> {
    await this.prisma.videoProject.update({
      where: { id },
      data: { vendorCostMicroUsd: { increment: microUsd } },
    });
  }

  /** The end of the money: what was kept and what came back, from auth's own answer. */
  async recordMoney(id: string, chargedMicroUsd: number, refundedMicroUsd: number): Promise<void> {
    await this.prisma.videoProject.update({
      where: { id },
      data: { chargedMicroUsd, refundedMicroUsd },
    });
  }

  async linkAssistantMessage(
    id: string,
    userId: string,
    assistantMessageId: string,
  ): Promise<boolean> {
    const result = await this.prisma.videoProject.updateMany({
      where: { id, userId, assistantMessageId: null },
      data: { assistantMessageId },
    });
    return result.count > 0;
  }

  /** PENDING to HELD: this worker took the shot. The money is the project's, so there is no hold to take. */
  async claimShot(shotId: string): Promise<boolean> {
    return this.moveShot(shotId, VideoShotStatus.HELD, {});
  }

  /** FAILED back to PENDING on the next vendor of the ladder. It is not a counted remake. */
  async nextRung(
    shotId: string,
    rung: { rung: number; provider: string; model: string; priceKey: string; height: number },
  ): Promise<boolean> {
    const result = await this.prisma.videoShot.updateMany({
      where: { id: shotId, status: VideoShotStatus.FAILED },
      data: {
        status: VideoShotStatus.PENDING,
        rung: rung.rung,
        provider: rung.provider,
        model: rung.model,
        priceKey: rung.priceKey,
        height: rung.height,
        errorCode: null,
        providerOperationId: null,
        vendorCalledAt: null,
      },
    });
    return result.count > 0;
  }

  /** The drawn scene that takes the place of a filmed shot that could not be made. */
  async createDrawnFallback(
    projectId: string,
    userId: string,
    from: { sceneId: string; position: number; seconds: number; height: number | null },
  ): Promise<VideoShot> {
    return this.prisma.videoShot.upsert({
      where: {
        projectId_sceneId_kind: { projectId, sceneId: from.sceneId, kind: VideoShotKind.DRAWN },
      },
      create: {
        projectId,
        userId,
        sceneId: from.sceneId,
        position: from.position,
        kind: VideoShotKind.DRAWN,
        seconds: from.seconds,
        height: from.height,
      },
      update: {},
    });
  }

  async findKeptShotsExpired(
    now: Date,
    take: number,
  ): Promise<{ id: string; userId: string; outputFileId: string | null }[]> {
    return this.prisma.videoShot.findMany({
      where: {
        keepUntil: { lte: now },
        outputFileId: { not: null },
        status: { in: [...VIDEO_SHOT_KEPT_STATUSES] },
      },
      select: { id: true, userId: true, outputFileId: true },
      orderBy: { keepUntil: 'asc' },
      take,
    });
  }

  async forgetPurgedShots(shotIds: readonly string[]): Promise<number> {
    const result = await this.prisma.videoShot.updateMany({
      where: { id: { in: [...shotIds] } },
      data: { outputFileId: null, keepUntil: null },
    });
    return result.count;
  }

  async exportPageForUser(
    userId: string,
    take: number,
    now: Date,
    afterId?: string,
  ): Promise<{ data: VideoProjectExport; nextAfterId: string | null }> {
    const rows = await this.prisma.videoProject.findMany({
      where: { userId },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      take,
      ...(afterId === undefined ? {} : { cursor: { id: afterId }, skip: 1 }),
      include: SHOTS_IN_ORDER,
    });
    const last = rows.at(-1);
    return {
      data: buildVideoProjectExport(rows, now),
      nextAfterId: rows.length === take && last !== undefined ? last.id : null,
    };
  }

  /** Hard-deletes every project of one user in bounded batches; the shot rows go by cascade. */
  async deleteAllForUser(userId: string): Promise<PurgeOutcome> {
    return purgeInBatches(
      async (take) =>
        (
          await this.prisma.videoProject.findMany({
            where: { userId },
            select: { id: true },
            take,
          })
        ).map((row) => row.id),
      async (ids) =>
        (await this.prisma.videoProject.deleteMany({ where: { userId, id: { in: ids } } })).count,
      ACCOUNT_DELETION_BATCH_SIZE,
      ACCOUNT_DELETION_MAX_BATCHES,
    );
  }

  private async moveShot(
    shotId: string,
    to: VideoShotStatus,
    change: ShotChange,
  ): Promise<boolean> {
    const result = await this.prisma.videoShot.updateMany({
      where: { id: shotId, status: { in: shotStatusesThatMoveTo(to) } },
      data: { ...change, status: to },
    });
    return result.count > 0;
  }
}
