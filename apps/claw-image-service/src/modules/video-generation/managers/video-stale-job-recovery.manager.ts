import {
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from '@nestjs/common';

import { VideoFailureCode } from '../../../common/enums';
import { MEDIA_SETTING_KEYS } from '../../tunable-settings/constants/media-setting-keys.constants';
import { MediaSettingsService } from '../../tunable-settings/services/media-settings.service';
import { videoFailureMessage } from '../constants/video-failure.constants';
import {
  MS_PER_SECOND,
  VIDEO_STALE_SWEEP_INTERVAL_MS,
} from '../constants/video-generation.constants';
import { VideoGenerationRepository } from '../repositories/video-generation.repository';
import { isResumableVideoRow } from '../utilities/video-resume.utility';
import { VideoExecutionManager } from './video-execution.manager';

/**
 * Ends video jobs whose process died.
 *
 * A generation runs fire-and-forget inside the process that accepted it, so a
 * restart mid-job would leave the row GENERATING forever and the PAYG hold open.
 * A running job touches its row; one quiet for the lease is dead, at boot and on a
 * bounded interval alike. A dead row whose job the vendor keeps is left for the
 * service to resume while its hold has time. Each row goes through ONE conditional
 * write, so a live completion, failure or cancel that lands first always wins; only
 * rows this sweep actually moved get their hold released (never finalized).
 */
@Injectable()
export class VideoStaleJobRecoveryManager implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(VideoStaleJobRecoveryManager.name);
  private timer: NodeJS.Timeout | undefined;
  private sweeping = false;

  constructor(
    private readonly repository: VideoGenerationRepository,
    private readonly execution: VideoExecutionManager,
    private readonly settings: MediaSettingsService,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    await this.sweep(this.leaseMs());
    this.timer = setInterval(() => {
      void this.sweep(this.leaseMs());
    }, VIDEO_STALE_SWEEP_INTERVAL_MS);
    // Never keep the process alive just for this timer.
    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.timer !== undefined) {
      clearInterval(this.timer);
      this.timer = undefined;
    }
  }

  private leaseMs(): number {
    return this.settings.readMediaNumber(MEDIA_SETTING_KEYS.videoClipLeaseSeconds) * MS_PER_SECOND;
  }

  /** One bounded, single-flight pass. Never throws; returns how many rows it timed out. */
  async sweep(ageMs: number): Promise<number> {
    if (this.sweeping) {
      return 0;
    }
    this.sweeping = true;
    try {
      const cutoff = new Date(Date.now() - ageMs);
      const stale = await this.repository.findStale(cutoff);
      let recovered = 0;
      for (const row of stale) {
        if (isResumableVideoRow(row, Date.now())) {
          continue;
        }
        const code = VideoFailureCode.GENERATION_INTERRUPTED;
        const moved = await this.repository.timeOutIfStale(row.id, cutoff, {
          errorCode: code,
          errorMessage: videoFailureMessage(code),
        });
        if (!moved) {
          continue;
        }
        recovered += 1;
        if (row.paygReservationId !== null) {
          await this.execution.releaseAbandoned(row.paygReservationId, row.id);
        }
      }
      if (recovered > 0) {
        this.logger.warn(
          `videoStaleRecovery recovered=${String(recovered)} ageMs=${String(ageMs)}`,
        );
      }
      return recovered;
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'unknown error';
      this.logger.error(`videoStaleRecovery sweep failed: ${message}`);
      return 0;
    } finally {
      this.sweeping = false;
    }
  }
}
