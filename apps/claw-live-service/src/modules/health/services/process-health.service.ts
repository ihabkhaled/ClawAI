import { Injectable } from '@nestjs/common';

import { AppConfig } from '../../../app/config/app.config';
import { currentRoleRunsHighlightEngine } from '../../../common/utilities/live-role.utility';
import {
  HIGHLIGHT_SCANNER_CLOCK_SKEW_MS,
  HIGHLIGHT_SCANNER_HEARTBEAT_STALE_MS,
} from '../../highlights/upload-check/constants/highlight-upload-check.constants';
import { HighlightScannerHealthRepository } from '../../highlights/upload-check/repositories/highlight-scanner-health.repository';
import { highlightUploadScanMaySkip } from '../../highlights/upload-check/utilities/highlight-upload-check-plan.utility';
import { VideoDownloaderHealthClient } from '../clients/video-downloader-health.client';
import {
  HIGHLIGHT_WORKER_HEALTH_KEY,
  VIDEO_DOWNLOADER_HEALTH_KEY,
} from '../constants/process-health.constants';
import { ProcessHealthState } from '../enums/process-health-state.enum';
import type { ProcessHealthReport } from '../types/process-health.types';

/**
 * The containers only this service can see. `video-downloader` is asked directly. `highlight-worker` listens on
 * nothing and nothing here connects to it: the proof it lives is the row it rewrites every minute in this database
 * (`highlight_scanner_health.checked_at`, written whether or not the scanner answers).
 */
@Injectable()
export class ProcessHealthService {
  constructor(
    private readonly downloader: VideoDownloaderHealthClient,
    private readonly heartbeats: HighlightScannerHealthRepository,
  ) {}

  async report(databaseUp: boolean): Promise<ProcessHealthReport> {
    const [downloader, worker] = await Promise.all([
      this.downloader.ping(),
      this.highlightWorker(databaseUp),
    ]);
    const report: ProcessHealthReport = {
      [VIDEO_DOWNLOADER_HEALTH_KEY]: this.stateOf(downloader),
    };
    return worker === null ? report : { ...report, [HIGHLIGHT_WORKER_HEALTH_KEY]: worker };
  }

  private stateOf(answered: boolean | null): ProcessHealthState {
    if (answered === null) return ProcessHealthState.DISABLED;
    return answered ? ProcessHealthState.UP : ProcessHealthState.DOWN;
  }

  /** Null is "not measured": the database could not be asked, which is not the worker's outage. */
  private async highlightWorker(databaseUp: boolean): Promise<ProcessHealthState | null> {
    // LIVE_ROLE=all (development): the engine runs in this very process.
    if (currentRoleRunsHighlightEngine()) return ProcessHealthState.UP;
    // A non-production split with the scanner skipped writes no heartbeat row at all.
    if (highlightUploadScanMaySkip(AppConfig.get())) return ProcessHealthState.DISABLED;
    if (!databaseUp) return null;
    try {
      const record = await this.heartbeats.read();
      return this.stateOf(record !== null && this.isFresh(record.checkedAt));
    } catch {
      return null;
    }
  }

  private isFresh(checkedAt: Date): boolean {
    const ageMs = Date.now() - checkedAt.getTime();
    return (
      ageMs <= HIGHLIGHT_SCANNER_HEARTBEAT_STALE_MS && ageMs >= -HIGHLIGHT_SCANNER_CLOCK_SKEW_MS
    );
  }
}
