import { and, or } from '@prisma/orm-postgres/orm-client';
import { requireRow } from '@claw/shared-utilities';
import { Injectable } from '@nestjs/common';

import {
  type VideoProject,
  VideoProjectStatus,
  VideoProjectStep,
  type VideoShot,
  VideoShotKind,
  VideoShotStatus,
} from '../../../generated/prisma';
import type { InputJsonValue } from '../../../common/types/database-json.types';
import type { VisibleSession } from '../../../infrastructure/database/prisma/visible-columns.types';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import {
  ACCOUNT_DELETION_BATCH_SIZE,
  ACCOUNT_DELETION_MAX_BATCHES,
} from '../../account-deletion/constants/account-deletion.constants';
import type { PurgeOutcome } from '../../account-deletion/types/account-deletion.types';
import { purgeInBatches } from '../../account-deletion/utilities/purge-in-batches.utility';
import {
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
  /** Every read of a project loads its shots in their order. */
  private readonly projects;

  constructor(private readonly prisma: PrismaService) {
    this.projects = prisma.orm.public.VideoProject.include('shots', (shots) =>
      shots.orderBy((shot) => shot.position.asc()),
    );
  }

  /** A second create with the same user and key returns the first project (a double tap). */
  async create(data: NewProject): Promise<VideoProjectWithShots> {
    const key = data.idempotencyKey ?? null;
    const existing = key === null ? null : await this.findByKey(data.userId, key);
    if (existing !== null) {
      return existing;
    }
    try {
      return await this.projects.create({
        userId: data.userId,
        workspaceId: data.workspaceId ?? null,
        threadId: data.threadId ?? null,
        messageId: data.messageId ?? null,
        assistantMessageId: data.assistantMessageId ?? null,
        idempotencyKey: key,
        kind: data.kind,
        spec: data.spec as InputJsonValue,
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
        // An insert of no rows is refused, so a project without shots names no relation.
        ...(data.shots.length === 0
          ? {}
          : {
              shots: (shots) =>
                shots.create(
                  data.shots.map((shot) => ({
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
                ),
            }),
      });
    } catch (error: unknown) {
      const winner = key === null ? null : await this.findByKey(data.userId, key);
      // No row won the race: the failure itself goes on to the caller.
      return winner ?? Promise.reject(error);
    }
  }

  async findByKey(userId: string, key: string): Promise<VideoProjectWithShots | null> {
    return this.projects.where({ userId, idempotencyKey: key }).first();
  }

  /** A stranger's id reads as missing (null), the same as an id that does not exist. */
  async findByIdForUser(id: string, userId: string): Promise<VideoProjectWithShots | null> {
    return this.projects.where({ id, userId }).first();
  }

  async findById(id: string): Promise<VideoProjectWithShots | null> {
    return this.projects.where({ id }).first();
  }

  async listForUser(userId: string, take: number, afterId?: string): Promise<VideoProject[]> {
    const cursor = afterId === undefined ? undefined : await this.cursorOf(afterId);
    return cursor === null
      ? []
      : this.prisma.orm.public.VideoProject.where({ userId })
          .orderBy([(project) => project.createdAt.desc(), (project) => project.id.desc()])
          .with((query) => cursor !== undefined && query.cursor(cursor))
          .limit(take)
          .all();
  }

  /**
   * DRAFT to QUEUED, only while the quote is still valid; a second Start changes nothing. The two per-user limits
   * are counted again here under one lock per user, so videos started at the same moment cannot all pass them.
   */
  confirmStart(id: string, userId: string, now: Date, limits: StartLimits): Promise<StartOutcome> {
    return this.prisma.transaction(async (tx) => {
      await tx.query(
        tx.raw
          .sql`SELECT pg_advisory_xact_lock(hashtextextended(${`video-start:${userId}`}, 0))::text AS "locked"`
          .returnsRow({ locked: 'pg/text@1' })
          .build(),
      );
      const draft = tx.orm.public.VideoProject.where({
        id,
        userId,
        status: VideoProjectStatus.DRAFT,
      }).where((project) => project.quoteExpiresAt.gt(now));
      const project = await draft.select('payer').first();
      if (project === null) return 'unchanged';
      const active = await this.count(this.activeOf(tx, userId));
      if (active >= limits.perUserAtOnce) return 'busy';
      if (project.payer === 'PLAN_FREE_COUNT') {
        const used = await this.count(this.freeOf(tx, userId, limits.freeSince));
        if (used >= limits.freePerMonth) return 'freeUsed';
      }
      await draft.updateAndCount({ status: VideoProjectStatus.QUEUED, confirmedAt: now });
      return 'started';
    });
  }

  /** One writer at a time: succeeds when nobody holds the lease, it ran out, or the caller holds it. */
  async claimLease(id: string, owner: string, now: Date, ttlSeconds: number): Promise<boolean> {
    const result = await this.prisma.orm.public.VideoProject.where({ id })
      .where((project) =>
        and(
          project.status.in([...VIDEO_PROJECT_LEASABLE_STATUSES]),
          or(
            project.leaseOwner.isNull(),
            project.leaseExpiresAt.lte(now),
            project.leaseOwner.eq(owner),
          ),
        ),
      )
      .updateAndCount((project, { fns }) => ({
        leaseOwner: owner,
        leaseExpiresAt: leaseExpiry(now, ttlSeconds),
        status: VideoProjectStatus.RUNNING,
        resumeCount: fns.raw`${project.resumeCount} + ${1}`.returns('pg/int4@1'),
      }));
    if (result === 0) {
      return false;
    }
    await this.prisma.orm.public.VideoProject.where({ id, startedAt: null }).updateAndCount({
      startedAt: now,
    });
    return true;
  }

  async renewLease(id: string, owner: string, now: Date, ttlSeconds: number): Promise<boolean> {
    const result = await this.prisma.orm.public.VideoProject.where({ id, leaseOwner: owner })
      .where((project) => project.leaseExpiresAt.gt(now))
      .updateAndCount({ leaseExpiresAt: leaseExpiry(now, ttlSeconds) });
    return result > 0;
  }

  async releaseLease(id: string, owner: string): Promise<void> {
    await this.prisma.orm.public.VideoProject.where({ id, leaseOwner: owner }).updateAndCount({
      leaseOwner: null,
      leaseExpiresAt: null,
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
    const result = await this.prisma.orm.public.VideoProject.where({
      id,
      leaseOwner: owner,
      step: from,
    })
      .where((project) => project.leaseExpiresAt.gt(now))
      .updateAndCount({ step: to });
    return result > 0;
  }

  /** Ends a RUNNING project and frees the lease. Never revives a finished one. */
  async finish(id: string, owner: string, now: Date, outcome: ProjectOutcome): Promise<boolean> {
    const result = await this.prisma.orm.public.VideoProject.where({
      id,
      leaseOwner: owner,
      status: VideoProjectStatus.RUNNING,
    }).updateAndCount({
      status: outcome.status,
      errorCode: outcome.errorCode ?? null,
      errorMessage: outcome.errorMessage ?? null,
      outputFileId: outcome.outputFileId ?? null,
      outputMs: outcome.outputMs ?? null,
      shotsKeepUntil: outcome.shotsKeepUntil ?? null,
      completedAt: now,
      leaseOwner: null,
      leaseExpiresAt: null,
    });
    return result > 0;
  }

  /** A draft stops at once; a queued or running job is told to stop and its worker winds it down. */
  async requestStop(id: string, userId: string, now: Date): Promise<boolean> {
    const draft = await this.prisma.orm.public.VideoProject.where({
      id,
      userId,
      status: VideoProjectStatus.DRAFT,
    }).updateAndCount({ status: VideoProjectStatus.STOPPED, completedAt: now });
    if (draft > 0) {
      return true;
    }
    const active = await this.prisma.orm.public.VideoProject.where({
      id,
      userId,
      stopRequestedAt: null,
    })
      .where((project) => project.status.in([...VIDEO_PROJECT_LEASABLE_STATUSES]))
      .updateAndCount({ stopRequestedAt: now });
    if (active > 0) {
      return true;
    }
    const already = await this.prisma.orm.public.VideoProject.where({ id, userId })
      .where((project) =>
        and(
          project.status.in([...VIDEO_PROJECT_LEASABLE_STATUSES]),
          project.stopRequestedAt.isNotNull(),
        ),
      )
      .select('id')
      .first();
    return already !== null;
  }

  async findNeedingWorker(now: Date, take: number): Promise<VideoProjectWithShots[]> {
    return this.projects
      .where((project) =>
        and(
          project.status.in([...VIDEO_PROJECT_LEASABLE_STATUSES]),
          or(project.leaseExpiresAt.isNull(), project.leaseExpiresAt.lte(now)),
        ),
      )
      .orderBy((project) => project.createdAt.asc())
      .limit(take)
      .all();
  }

  async incrementAssembleAttempts(id: string): Promise<void> {
    requireRow(
      await this.prisma.orm.public.VideoProject.where({ id }).updateFirst((project, { fns }) => ({
        assembleAttempts: fns.raw`${project.assembleAttempts} + ${1}`.returns('pg/int4@1'),
      })),
      'VideoProject',
    );
  }

  async addPlatformCost(id: string, microUsd: number): Promise<void> {
    requireRow(
      await this.prisma.orm.public.VideoProject.where({ id }).updateFirst((project, { fns }) => ({
        platformCostMicroUsd: fns.raw`${project.platformCostMicroUsd} + ${microUsd}`.returns(
          'pg/int4@1',
        ),
      })),
      'VideoProject',
    );
  }

  /** Books one refund, once. A second call finds the reason already set and changes nothing. */
  async recordRefund(id: string, refundMicroUsd: number, reason: string): Promise<boolean> {
    const result = await this.prisma.orm.public.VideoProject.where({
      id,
      refundReason: null,
    }).updateAndCount({ refundedMicroUsd: refundMicroUsd, refundReason: reason });
    return result > 0;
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
    const result = await this.movableShot(shotId, VideoShotStatus.RUNNING).updateAndCount(
      (shot, { fns }) => ({
        vendorCalledAt: now,
        attempts: fns.raw`${shot.attempts} + ${1}`.returns('pg/int4@1'),
        status: VideoShotStatus.RUNNING,
      }),
    );
    return result > 0;
  }

  async setProviderOperation(shotId: string, operationId: string): Promise<boolean> {
    const result = await this.prisma.orm.public.VideoShot.where({
      id: shotId,
      status: VideoShotStatus.RUNNING,
    }).updateAndCount({ providerOperationId: operationId });
    return result > 0;
  }

  async setHold(shotId: string, reservationId: string): Promise<boolean> {
    const result = await this.prisma.orm.public.VideoShot.where({
      id: shotId,
      status: VideoShotStatus.RUNNING,
    }).updateAndCount({ holdReservationId: reservationId });
    return result > 0;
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
    const result = await this.prisma.orm.public.VideoShot.where({
      id: shotId,
      status: VideoShotStatus.FAILED,
    })
      .where((shot) => shot.remakes.lt(maxRemakes))
      .updateAndCount((shot, { fns }) => ({
        status: VideoShotStatus.PENDING,
        remakes: fns.raw`${shot.remakes} + ${1}`.returns('pg/int4@1'),
        errorCode: null,
        providerOperationId: null,
        vendorCalledAt: null,
      }));
    return result > 0;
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
    const result = await this.prisma.orm.public.VideoShot.where({
      id: shotId,
      status: VideoShotStatus.STORED,
    }).updateAndCount({ holdReservationId: reservationId, holdExpiresAt });
    return result > 0;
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
    return this.prisma.transaction(async (tx) => {
      const moved = await tx.orm.public.VideoShot.where({
        id: shotId,
        projectId,
        status: VideoShotStatus.STORED,
      }).updateAndCount({
        status: VideoShotStatus.SETTLED,
        chargedMicroUsd,
        vendorCostMicroUsd,
        holdReservationId: null,
        holdExpiresAt: null,
      });
      if (moved === 0) {
        return false;
      }
      requireRow(
        await tx.orm.public.VideoProject.where({ id: projectId }).updateFirst(
          (project, { fns }) => ({
            chargedMicroUsd: fns.raw`${project.chargedMicroUsd} + ${chargedMicroUsd}`.returns(
              'pg/int4@1',
            ),
          }),
        ),
        'VideoProject',
      );
      return true;
    });
  }

  // -- The runner (every paid step holds and settles on its own; the project keeps the payer and the cost book) ---------------------------------

  async setOutput(id: string, owner: string, fileId: string, ms: number | null): Promise<boolean> {
    const result = await this.prisma.orm.public.VideoProject.where({
      id,
      leaseOwner: owner,
      status: VideoProjectStatus.RUNNING,
    }).updateAndCount({ outputFileId: fileId, outputMs: ms });
    return result > 0;
  }

  /** A draft nobody started and nobody paid for: closed so it is not listed forever. */
  async closeExpiredDraft(id: string, now: Date): Promise<boolean> {
    const result = await this.prisma.orm.public.VideoProject.where({
      id,
      status: VideoProjectStatus.DRAFT,
    }).updateAndCount({
      status: VideoProjectStatus.STOPPED,
      completedAt: now,
      errorCode: 'EXPIRED',
    });
    return result > 0;
  }

  async findExpiredDrafts(cutoff: Date, take: number): Promise<VideoProject[]> {
    return this.prisma.orm.public.VideoProject.where({ status: VideoProjectStatus.DRAFT })
      .where((project) => project.quoteExpiresAt.lt(cutoff))
      .orderBy((project) => project.quoteExpiresAt.asc())
      .limit(take)
      .all();
  }

  async countActiveForUser(userId: string): Promise<number> {
    return this.count(this.activeOf(this.prisma, userId));
  }

  /** Free monthly videos this user has used since a moment: delivered or still in the making. A failed or stopped one gives its place back. */
  async countFreeSince(userId: string, since: Date): Promise<number> {
    return this.count(this.freeOf(this.prisma, userId, since));
  }

  private activeOf(
    session: VisibleSession,
    userId: string,
  ): VisibleSession['orm']['public']['VideoProject'] {
    return session.orm.public.VideoProject.where({ userId }).where((project) =>
      project.status.in([...VIDEO_PROJECT_LEASABLE_STATUSES]),
    );
  }

  private freeOf(
    session: VisibleSession,
    userId: string,
    since: Date,
  ): VisibleSession['orm']['public']['VideoProject'] {
    return session.orm.public.VideoProject.where({ userId, payer: 'PLAN_FREE_COUNT' }).where(
      (project) =>
        and(
          project.createdAt.gte(since),
          project.status.in([
            VideoProjectStatus.QUEUED,
            VideoProjectStatus.RUNNING,
            VideoProjectStatus.COMPLETED,
          ]),
        ),
    );
  }

  private async count(projects: VisibleSession['orm']['public']['VideoProject']): Promise<number> {
    return (await projects.aggregate((agg) => ({ total: agg.count() }))).total;
  }

  /** The sort position of the row a page starts after; null when it no longer exists. */
  private async cursorOf(id: string): Promise<{ createdAt: Date; id: string } | null> {
    return this.prisma.orm.public.VideoProject.where({ id }).select('createdAt', 'id').first();
  }

  async countQueued(): Promise<number> {
    return this.prisma.orm.public.VideoProject.where({ status: VideoProjectStatus.QUEUED })
      .aggregate((agg) => ({ total: agg.count() }))
      .then(({ total }) => total);
  }

  /** 1 is next: the projects confirmed before this one that are still waiting for a worker. */
  async queuePositionOf(id: string, confirmedAt: Date): Promise<number> {
    const ahead = (
      await this.prisma.orm.public.VideoProject.where({ status: VideoProjectStatus.QUEUED })
        .where((project) => and(project.id.neq(id), project.confirmedAt.lt(confirmedAt)))
        .aggregate((agg) => ({ total: agg.count() }))
    ).total;
    return ahead + 1;
  }

  /**
   * What the platform spent today on video it did not charge: repeats, dearer fallback vendors, lost in-flight
   * shots, and the whole vendor cost of the free monthly videos. The daily platform cap reads this.
   */
  async platformSpendMicroSince(since: Date): Promise<number> {
    const [booked, free] = await Promise.all([
      this.prisma.orm.public.VideoProject.where((project) =>
        project.createdAt.gte(since),
      ).aggregate((agg) => ({ sumPlatformCostMicroUsd: agg.sum('platformCostMicroUsd') })),
      this.prisma.orm.public.VideoProject.where({ payer: 'PLAN_FREE_COUNT' })
        .where((project) => project.createdAt.gte(since))
        .aggregate((agg) => ({ sumVendorCostMicroUsd: agg.sum('vendorCostMicroUsd') })),
    ]);
    return (booked.sumPlatformCostMicroUsd ?? 0) + (free.sumVendorCostMicroUsd ?? 0);
  }

  /** Filmed shots that were sent to one vendor since a moment: the vendor's own daily limit. */
  async countVendorShotsSince(provider: string, since: Date): Promise<number> {
    return this.prisma.orm.public.VideoShot.where({ provider, kind: VideoShotKind.FILMED })
      .where((shot) => shot.vendorCalledAt.gte(since))
      .aggregate((agg) => ({ total: agg.count() }))
      .then(({ total }) => total);
  }

  async addVendorCost(id: string, microUsd: number): Promise<void> {
    requireRow(
      await this.prisma.orm.public.VideoProject.where({ id }).updateFirst((project, { fns }) => ({
        vendorCostMicroUsd: fns.raw`${project.vendorCostMicroUsd} + ${microUsd}`.returns(
          'pg/int4@1',
        ),
      })),
      'VideoProject',
    );
  }

  /** The end of the money: what was kept and what came back, from auth's own answer. */
  async recordMoney(id: string, chargedMicroUsd: number, refundedMicroUsd: number): Promise<void> {
    requireRow(
      await this.prisma.orm.public.VideoProject.where({ id }).updateFirst({
        chargedMicroUsd,
        refundedMicroUsd,
      }),
      'VideoProject',
    );
  }

  async linkAssistantMessage(
    id: string,
    userId: string,
    assistantMessageId: string,
  ): Promise<boolean> {
    const result = await this.prisma.orm.public.VideoProject.where({
      id,
      userId,
      assistantMessageId: null,
    }).updateAndCount({ assistantMessageId });
    return result > 0;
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
    const result = await this.prisma.orm.public.VideoShot.where({
      id: shotId,
      status: VideoShotStatus.FAILED,
    }).updateAndCount({
      status: VideoShotStatus.PENDING,
      rung: rung.rung,
      provider: rung.provider,
      model: rung.model,
      priceKey: rung.priceKey,
      height: rung.height,
      errorCode: null,
      providerOperationId: null,
      vendorCalledAt: null,
    });
    return result > 0;
  }

  /** The drawn scene that takes the place of a filmed shot that could not be made. */
  async createDrawnFallback(
    projectId: string,
    userId: string,
    from: { sceneId: string; position: number; seconds: number; height: number | null },
  ): Promise<VideoShot> {
    return this.prisma.orm.public.VideoShot.upsert({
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
      conflictOn: ['projectId', 'sceneId', 'kind'],
    });
  }

  async findKeptShotsExpired(
    now: Date,
    take: number,
  ): Promise<{ id: string; userId: string; outputFileId: string | null }[]> {
    return this.prisma.orm.public.VideoShot.where((shot) =>
      and(
        shot.keepUntil.lte(now),
        shot.outputFileId.isNotNull(),
        shot.status.in([...VIDEO_SHOT_KEPT_STATUSES]),
      ),
    )
      .select('id', 'userId', 'outputFileId')
      .orderBy((shot) => shot.keepUntil.asc())
      .limit(take)
      .all();
  }

  async forgetPurgedShots(shotIds: readonly string[]): Promise<number> {
    const result = await this.prisma.orm.public.VideoShot.where((shot) =>
      shot.id.in([...shotIds]),
    ).updateAndCount({ outputFileId: null, keepUntil: null });
    return result;
  }

  async exportPageForUser(
    userId: string,
    take: number,
    now: Date,
    afterId?: string,
  ): Promise<{ data: VideoProjectExport; nextAfterId: string | null }> {
    const cursor = afterId === undefined ? undefined : await this.cursorOf(afterId);
    const rows =
      cursor === null
        ? []
        : await this.projects
            .where({ userId })
            .orderBy([(project) => project.createdAt.asc(), (project) => project.id.asc()])
            .with((query) => cursor !== undefined && query.cursor(cursor))
            .limit(take)
            .all();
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
          await this.prisma.orm.public.VideoProject.where({ userId }).select('id').limit(take).all()
        ).map((row) => row.id),
      async (ids) =>
        this.prisma.orm.public.VideoProject.where({ userId })
          .where((project) => project.id.in(ids))
          .deleteAndCount(),
      ACCOUNT_DELETION_BATCH_SIZE,
      ACCOUNT_DELETION_MAX_BATCHES,
    );
  }

  private async moveShot(
    shotId: string,
    to: VideoShotStatus,
    change: ShotChange,
  ): Promise<boolean> {
    const result = await this.movableShot(shotId, to).updateAndCount({ ...change, status: to });
    return result > 0;
  }

  /** The shot, only while it is in a state that may move to `to`. */
  private movableShot(
    shotId: string,
    to: VideoShotStatus,
  ): ReturnType<PrismaService['orm']['public']['VideoShot']['where']> {
    return this.prisma.orm.public.VideoShot.where({ id: shotId }).where((shot) =>
      shot.status.in(shotStatusesThatMoveTo(to)),
    );
  }
}
