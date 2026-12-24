import { Inject, Injectable } from '@nestjs/common';

import { type VideoShot, VideoShotKind } from '../../../generated/prisma';
import {
  VIDEO_PROJECT_STORE,
  VIDEO_SHOT_RUNNER_PORT,
} from '../constants/video-project-runtime.constants';
import type { VideoProjectStore } from '../types/video-project-store.types';
import type { ShotRunnerPort } from '../types/video-ports.types';
import { shotRequestId } from '../utilities/video-project-units.utility';

/** STORED to SETTLED for a filmed clip: the meter books the hold of the kept clip first, then the row closes. */
@Injectable()
export class VideoProjectShotBooker {
  constructor(
    @Inject(VIDEO_PROJECT_STORE) private readonly store: VideoProjectStore,
    @Inject(VIDEO_SHOT_RUNNER_PORT) private readonly runner: ShotRunnerPort,
  ) {}

  async book(projectId: string, row: VideoShot): Promise<void> {
    if (row.kind === VideoShotKind.FILMED) {
      await this.runner.settle({
        requestId: shotRequestId(row),
        reservationId: row.holdReservationId,
        seconds: row.seconds,
      });
    }
    await this.store.settleShot(row.id, projectId, 0, row.vendorCostMicroUsd);
  }
}
