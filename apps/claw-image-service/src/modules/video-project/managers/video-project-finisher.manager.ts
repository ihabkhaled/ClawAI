import { Inject, Injectable } from '@nestjs/common';

import { VideoShotStatus } from '../../../generated/prisma';
import {
  VIDEO_CLOCK,
  VIDEO_END_CODES,
  VIDEO_MONEY_PORT,
  VIDEO_PROJECT_STORE,
} from '../constants/video-project-runtime.constants';
import { VIDEO_REFUND_REASON_NO_VIDEO } from '../constants/video-project.constants';
import type { StoredVideoPlan } from '../types/video-project-plan.types';
import type { RunContext } from '../types/video-project-run.types';
import type { VideoProjectStore } from '../types/video-project-store.types';
import type { VideoMoneyPort } from '../types/video-ports.types';
import { VideoProjectShotBooker } from './video-project-shot-booker.manager';
import { keepUntil } from '../utilities/video-project-money.utility';
import { chargedRequestIds, endedSteps } from '../utilities/video-project-units.utility';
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
        requestIds: chargedRequestIds(project.shots),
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

  /** Stored work is booked, work that never started is dropped. */
  private async closeOpenRows(ctx: RunContext): Promise<void> {
    const project = await ctx.project();
    for (const row of project.shots) {
      if (row.status === VideoShotStatus.STORED) {
        await this.booker.book(project.id, row);
      } else if (
        row.status === VideoShotStatus.PENDING ||
        row.status === VideoShotStatus.HELD ||
        row.status === VideoShotStatus.FAILED
      ) {
        await this.store.skip(row.id, row.errorCode ?? VIDEO_END_CODES.STOPPED);
      }
    }
  }
}
