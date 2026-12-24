import { Inject, Injectable } from '@nestjs/common';

import { type VideoShot, VideoShotKind, VideoShotStatus } from '../../../generated/prisma';
import {
  AUDIO_STEP_LIMIT,
  UNIT_PICTURE_REF_PREFIX,
  VIDEO_CLOCK,
  VIDEO_END_CODES,
  VIDEO_MONEY_PORT,
  VIDEO_PICTURE_PORT,
  VIDEO_PROJECT_STORE,
} from '../constants/video-project-runtime.constants';
import type { StoredVideoPlan, VideoShape } from '../types/video-project-plan.types';
import type { RunContext, StepEnd } from '../types/video-project-run.types';
import type { VideoProjectStore, VideoProjectWithShots } from '../types/video-project-store.types';
import type { PictureMakerPort, VideoMoneyPort } from '../types/video-ports.types';
import { lookupOptional } from '../utilities/video-project-lookup.utility';
import { keepUntil } from '../utilities/video-project-money.utility';
import { reachedPlanLimit } from '../utilities/video-project-plan-limit.utility';

/**
 * The pictures of a drawn video, one at a time. Each is its own hold, booked only when its file is kept. A picture
 * that cannot be made is skipped: the scene is drawn without it and nothing is charged for it.
 */
@Injectable()
export class VideoProjectPicturesManager {
  constructor(
    @Inject(VIDEO_PROJECT_STORE) private readonly store: VideoProjectStore,
    @Inject(VIDEO_CLOCK) private readonly clock: () => Date,
    @Inject(VIDEO_PICTURE_PORT) private readonly pictures: PictureMakerPort,
    @Inject(VIDEO_MONEY_PORT) private readonly money: VideoMoneyPort,
  ) {}

  async run(ctx: RunContext): Promise<StepEnd> {
    const first = await ctx.project();
    for (const row of first.shots.filter((shot) => shot.kind === VideoShotKind.PICTURE)) {
      for (let step = 0; step < AUDIO_STEP_LIMIT; step += 1) {
        if ((await ctx.check()) === 'STOP') return 'STOP';
        const project = await ctx.project();
        if (reachedPlanLimit(project.shots)) return 'DONE';
        const fresh = project.shots.find((shot) => shot.id === row.id);
        if (fresh === undefined || (await this.move(ctx, project, fresh))) break;
      }
    }
    return 'DONE';
  }

  /** One move of a picture row. True when the row has nothing left to do. */
  private async move(
    ctx: RunContext,
    project: VideoProjectWithShots,
    row: VideoShot,
  ): Promise<boolean> {
    switch (row.status) {
      case VideoShotStatus.SETTLED:
      case VideoShotStatus.SKIPPED:
        return true;
      case VideoShotStatus.STORED:
        await this.pictures.settle({ requestId: row.id, reservationId: row.holdReservationId });
        await this.store.settleShot(row.id, project.id, 0, row.vendorCostMicroUsd);
        return false;
      case VideoShotStatus.PENDING:
        await this.store.claimShot(row.id);
        return false;
      case VideoShotStatus.HELD:
        if (!(await this.costsNoMore(project, row))) {
          await this.store.markFailed(row.id, VIDEO_END_CODES.PICTURE_FAILED);
          return false;
        }
        if (!(await this.store.markRunning(row.id, this.clock()))) return false;
        await this.make(ctx, project, row);
        return false;
      case VideoShotStatus.RUNNING:
        // A restart in the middle of a call: it is not bought twice. The hold goes back, the platform pays.
        await this.pictures.release(row.id, row.holdReservationId);
        await this.store.markFailed(row.id, VIDEO_END_CODES.VENDOR_STATE_UNKNOWN);
        await this.bookLost(project, row);
        return false;
      case VideoShotStatus.FAILED:
        await this.store.skip(row.id, row.errorCode ?? VIDEO_END_CODES.PICTURE_FAILED);
        return false;
    }
  }

  /** The user accepted one price for this picture: a dearer one is never bought, the scene is drawn without it. */
  private async costsNoMore(project: VideoProjectWithShots, row: VideoShot): Promise<boolean> {
    const answer = await this.money.quote({
      userId: project.userId,
      units: {
        shots: [],
        pictures: [{ ref: `${UNIT_PICTURE_REF_PREFIX}${row.sceneId}`, count: 1 }],
        voice: null,
        music: null,
      },
    });
    return answer.ok && answer.priceMicroUsd <= this.costOf(project, row);
  }

  private costOf(project: VideoProjectWithShots, row: VideoShot): number {
    const plan = project.spec as unknown as StoredVideoPlan;
    return lookupOptional(plan.vendorLines, `${UNIT_PICTURE_REF_PREFIX}${row.sceneId}`) ?? 0;
  }

  private async bookLost(project: VideoProjectWithShots, row: VideoShot): Promise<void> {
    const cost = this.costOf(project, row);
    if (cost <= 0) return;
    await this.store.addVendorCost(project.id, cost);
    await this.store.addPlatformCost(project.id, cost);
  }

  private async make(
    ctx: RunContext,
    project: VideoProjectWithShots,
    row: VideoShot,
  ): Promise<void> {
    const outcome = await this.pictures.make({
      userId: project.userId,
      requestId: row.id,
      prompt: row.prompt ?? '',
      shape: project.shape as VideoShape,
      onHold: async (reservationId) => {
        await this.store.setHold(row.id, reservationId);
      },
      isCancelled: () => ctx.shouldEnd(),
    });
    ctx.assertHeld();
    if (outcome.kind === 'UNAVAILABLE') {
      await this.store.markFailed(
        row.id,
        outcome.reason === VIDEO_END_CODES.PLAN_LIMIT
          ? VIDEO_END_CODES.PLAN_LIMIT
          : VIDEO_END_CODES.PICTURE_FAILED,
      );
      return;
    }
    const cost = this.costOf(project, row);
    const stored = await this.store.markStored(row.id, {
      outputFileId: outcome.fileId,
      outputBytes: outcome.bytes,
      outputMs: 0,
      keepUntil: keepUntil(this.clock(), ctx.settings.shotKeepDays),
      vendorCostMicroUsd: cost,
    });
    if (stored) await this.store.addVendorCost(project.id, cost);
  }
}
