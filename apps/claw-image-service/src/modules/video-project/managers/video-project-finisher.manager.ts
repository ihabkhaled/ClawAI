import { Inject, Injectable, Optional } from '@nestjs/common';

import { type VideoShot, VideoShotKind, VideoShotStatus } from '../../../generated/prisma';
import {
  VIDEO_CLOCK,
  VIDEO_END_CODES,
  VIDEO_MONEY_PORT,
  VIDEO_MUSIC_PORT,
  VIDEO_PICTURE_PORT,
  VIDEO_PROJECT_STORE,
  VIDEO_VOICE_PORT,
} from '../constants/video-project-runtime.constants';
import { VIDEO_REFUND_REASON_NO_VIDEO } from '../constants/video-project.constants';
import type { StoredVideoPlan } from '../types/video-project-plan.types';
import type { RunContext } from '../types/video-project-run.types';
import type { VideoProjectStore, VideoProjectWithShots } from '../types/video-project-store.types';
import type {
  MusicMakerPort,
  PictureMakerPort,
  VideoMoneyPort,
  VoiceMakerPort,
} from '../types/video-ports.types';
import { VideoProjectShotBooker } from './video-project-shot-booker.manager';
import { keepUntil } from '../utilities/video-project-money.utility';
import { lookupOptional } from '../utilities/video-project-lookup.utility';
import {
  chargedRequestIds,
  endedSteps,
  isReusedRow,
  unitRefOf,
} from '../utilities/video-project-units.utility';
import { VideoEndReason } from '../../video-quote/video-quote.enums';
import { planVideoEnd } from '../../video-quote/utilities/video-end-plan.utility';

/**
 * The end of a project. Each paid step already settled or released its own hold when it ended, so a finished or
 * stopped project owes nothing more here: a clip the vendor accepted was kept and paid, everything else was never
 * charged. Only "our fault, no video" moves money: the paid clips are refunded and what the platform lost is booked.
 */
@Injectable()
export class VideoProjectFinisherManager {
  constructor(
    @Inject(VIDEO_PROJECT_STORE) private readonly store: VideoProjectStore,
    @Inject(VIDEO_MONEY_PORT) private readonly money: VideoMoneyPort,
    @Inject(VIDEO_CLOCK) private readonly clock: () => Date,
    private readonly booker: VideoProjectShotBooker,
    @Optional() @Inject(VIDEO_VOICE_PORT) private readonly voice?: VoiceMakerPort,
    @Optional() @Inject(VIDEO_MUSIC_PORT) private readonly music?: MusicMakerPort,
    @Optional() @Inject(VIDEO_PICTURE_PORT) private readonly pictures?: PictureMakerPort,
  ) {}

  async complete(ctx: RunContext, fileId: string): Promise<void> {
    const project = await ctx.project();
    await this.store.finish(project.id, ctx.owner, this.clock(), {
      status: 'COMPLETED',
      outputFileId: fileId,
      outputMs: project.outputMs ?? null,
      shotsKeepUntil: keepUntil(this.clock(), ctx.settings.shotKeepDays),
    });
  }

  /** Stop: finished clips stay paid and stay kept for a retry; rows that never started are dropped. */
  async stop(ctx: RunContext): Promise<void> {
    await this.closeOpenRows(ctx);
    await this.store.finish(ctx.projectId, ctx.owner, this.clock(), {
      status: 'STOPPED',
      errorCode: VIDEO_END_CODES.STOPPED,
      shotsKeepUntil: keepUntil(this.clock(), ctx.settings.shotKeepDays),
    });
  }

  /**
   * Our fault and no video: every paid clip is given back (the wallet only, never more than it paid), the
   * platform's lost vendor bill is booked, and the project closes. A hold that is still open makes the call ask
   * again on the next run; nothing is refunded twice because the meter refunds each hold once.
   */
  async noVideo(ctx: RunContext, errorCode: string): Promise<void> {
    await this.closeOpenRows(ctx);
    const project = await ctx.project();
    const plan = project.spec as unknown as StoredVideoPlan;
    const ending = planVideoEnd({
      reason: VideoEndReason.OUR_FAULT,
      steps: endedSteps(plan, project.shots),
      videoDelivered: false,
      keptShotsReadyToAssemble: false,
      assembleAlreadyRetried: true,
    });
    if (project.payer !== 'PLAN_FREE_COUNT') {
      const refund = await this.money.refundHolds({
        userId: project.userId,
        since: project.createdAt,
        requestIds: [...chargedRequestIds(project.shots), ...this.audioRequestIds(project.shots)],
      });
      if (refund.pending) {
        throw new Error(
          'a hold of this video is still open; the refund is asked again on the next run',
        );
      }
      await this.store.recordRefund(
        project.id,
        refund.refundedMicroUsd,
        VIDEO_REFUND_REASON_NO_VIDEO,
      );
    }
    if (ending.platformCostMicro > 0) {
      await this.store.addPlatformCost(project.id, ending.platformCostMicro);
    }
    await this.store.finish(project.id, ctx.owner, this.clock(), {
      status: 'FAILED',
      errorCode,
      shotsKeepUntil: keepUntil(this.clock(), ctx.settings.shotKeepDays),
    });
  }

  /** The voice and the music this project paid for are given back too. */
  private audioRequestIds(shots: readonly VideoShot[]): string[] {
    return shots
      .filter((shot) => shot.status === VideoShotStatus.SETTLED && !isReusedRow(shot))
      .flatMap((shot) => {
        if (shot.kind === VideoShotKind.VOICE) return this.voice?.holdRequestIds(shot.id) ?? [];
        return shot.kind === VideoShotKind.MUSIC ? (this.music?.holdRequestIds(shot.id) ?? []) : [];
      });
  }

  /**
   * Stored work is paid and booked, work that never started is dropped. A picture, voice or music still marked
   * running here lost its worker in the middle of the call: its hold goes back and the platform bears the bill.
   */
  private async closeOpenRows(ctx: RunContext): Promise<void> {
    const project = await ctx.project();
    for (const row of project.shots) {
      if (row.status === VideoShotStatus.STORED) {
        await this.settleExtra(project, row);
        await this.booker.book(project.id, row);
      } else if (row.status === VideoShotStatus.RUNNING) {
        await this.dropLost(project, row);
      } else if (
        row.status === VideoShotStatus.PENDING ||
        row.status === VideoShotStatus.HELD ||
        row.status === VideoShotStatus.FAILED
      ) {
        await this.store.skip(row.id, row.errorCode ?? VIDEO_END_CODES.STOPPED);
      }
    }
  }

  /** The hold of a stored picture, voice or music is finalized before its row closes (the booker does clips). */
  private async settleExtra(project: VideoProjectWithShots, row: VideoShot): Promise<void> {
    const hold = { requestId: row.id, reservationId: row.holdReservationId };
    if (row.kind === VideoShotKind.PICTURE) await this.pictures?.settle(hold);
    if (row.kind === VideoShotKind.MUSIC) await this.music?.settle({ ...hold, units: 1 });
    if (row.kind === VideoShotKind.VOICE) {
      const plan = project.spec as unknown as StoredVideoPlan;
      await this.voice?.settle({ ...hold, units: plan.voiceText?.length ?? 0 });
    }
  }

  private async dropLost(project: VideoProjectWithShots, row: VideoShot): Promise<void> {
    const maker = this.makerOf(row.kind);
    if (maker === undefined) return;
    await maker.release(row.id, row.holdReservationId);
    await this.store.markFailed(row.id, VIDEO_END_CODES.VENDOR_STATE_UNKNOWN);
    await this.store.skip(row.id, VIDEO_END_CODES.VENDOR_STATE_UNKNOWN);
    const plan = project.spec as unknown as StoredVideoPlan;
    const cost = lookupOptional(plan.vendorLines, unitRefOf(plan, row)) ?? 0;
    if (cost <= 0) return;
    await this.store.addVendorCost(project.id, cost);
    await this.store.addPlatformCost(project.id, cost);
  }

  /** Only the extras: a running clip is the shot manager's own business. */
  private makerOf(kind: VideoShotKind): Pick<PictureMakerPort, 'release'> | undefined {
    if (kind === VideoShotKind.PICTURE) return this.pictures;
    if (kind === VideoShotKind.VOICE) return this.voice;
    return kind === VideoShotKind.MUSIC ? this.music : undefined;
  }
}
