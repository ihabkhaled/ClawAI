import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
  Optional,
} from '@nestjs/common';

import { currentRoleRunsHighlightPublishing } from '../../../../common/utilities/live-role.utility';
import { HIGHLIGHT_CLIPS_DIRECTORY } from '../../contracts/constants/highlight-storage.constants';
import {
  HIGHLIGHT_CLIP_STORE_PORT,
  HIGHLIGHT_EVENT_PORT,
} from '../../contracts/constants/highlight-tokens.constants';
import type { ClipStorePort } from '../../contracts/ports/highlight-clip-store.port';
import type { EventPort } from '../../contracts/ports/highlight-event.port';
import { HighlightVolumeAdapter } from '../adapters/highlight-volume.adapter';
import {
  HIGHLIGHT_RESULT_WIPE_BATCH,
  HIGHLIGHT_RESULT_WIPE_INTERVAL_MS,
  HIGHLIGHT_RESULT_WIPE_LOCK_KEY,
  HIGHLIGHT_RESULT_WIPE_LOCK_TTL_MS,
  HIGHLIGHT_RESULT_WIPE_MAX_ROUNDS,
} from '../constants/highlight-retention.constants';
import { HighlightResultWipeRepository } from '../repositories/highlight-result-wipe.repository';
import type { HighlightRetentionCutoffs } from '../types/highlight-retention.types';
import { HighlightSweepRunnerService } from './highlight-sweep-runner.service';

/**
 * Wipes the results of every job whose download time is over (ADR-249). LIVE_ROLE api and all: it
 * needs the clip volume and the whole database. It runs when the process starts and every 30 s, so
 * results are gone within about 30 s of the deadline (about 90 s if a replica died holding the
 * lock). Reads and downloads refuse at the deadline itself, whether or not this has run.
 *
 * A job is marked wiped only once its text, files, folder and replay buffer are all gone; until
 * then it stays due and every pass tries again, so a failure or a restart loses nothing.
 */
@Injectable()
export class HighlightResultWipeService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(HighlightResultWipeService.name);
  private timer: NodeJS.Timeout | undefined;
  private running = false;

  constructor(
    private readonly runner: HighlightSweepRunnerService,
    private readonly repository: HighlightResultWipeRepository,
    private readonly volume: HighlightVolumeAdapter,
    @Optional() @Inject(HIGHLIGHT_EVENT_PORT) private readonly events?: EventPort,
    @Optional()
    @Inject(HIGHLIGHT_CLIP_STORE_PORT)
    private readonly store?: ClipStorePort,
  ) {}

  onApplicationBootstrap(): void {
    if (!currentRoleRunsHighlightPublishing()) return;
    this.timer = setInterval(() => void this.tick(), HIGHLIGHT_RESULT_WIPE_INTERVAL_MS);
    this.timer.unref();
    // What came due while the process was down goes at once.
    void this.tick();
  }

  onModuleDestroy(): void {
    clearInterval(this.timer);
    this.timer = undefined;
  }

  /** How many jobs were wiped in this pass. */
  async tick(now: Date = new Date()): Promise<number> {
    if (this.running) return 0;
    this.running = true;
    try {
      const cutoffs = await this.runner.cutoffs(now);
      return await this.runner.runLocked(
        HIGHLIGHT_RESULT_WIPE_LOCK_KEY,
        [{ name: 'expired results', run: () => this.wipeDue(cutoffs) }],
        HIGHLIGHT_RESULT_WIPE_LOCK_TTL_MS,
      );
    } finally {
      this.running = false;
    }
  }

  /** A job that fails is skipped for the rest of the pass, so it cannot hold the others back. */
  private async wipeDue(cutoffs: HighlightRetentionCutoffs): Promise<number> {
    const failed: string[] = [];
    let wiped = 0;
    for (let round = 0; round < HIGHLIGHT_RESULT_WIPE_MAX_ROUNDS; round += 1) {
      const due = await this.repository.findDue(cutoffs, failed, HIGHLIGHT_RESULT_WIPE_BATCH);
      if (due.length === 0) break;
      for (const jobId of due) {
        if (await this.wipe(jobId, cutoffs.now)) wiped += 1;
        else failed.push(jobId);
      }
    }
    return wiped;
  }

  /** Text first, so it is gone even while a file cannot be deleted. */
  private async wipe(jobId: string, now: Date): Promise<boolean> {
    try {
      if (!(await this.repository.scrub(jobId, now))) return false;
      if (!(await this.removeFiles(jobId, now))) return false;
      await this.events?.discard(jobId);
      await this.repository.markWiped(jobId, now);
      return true;
    } catch {
      this.logger.warn(`results of job ${jobId} are not wiped yet; the next pass tries again`);
      return false;
    }
  }

  /** Each recorded file, then the job's folder with anything nobody recorded. */
  private async removeFiles(jobId: string, now: Date): Promise<boolean> {
    const { store } = this;
    if (store === undefined) return false;
    let isGone = true;
    for (const file of await this.repository.listResultFiles(jobId)) {
      try {
        await store.delete(file.relativePath);
        await this.repository.markFileDeleted(file.id, now);
      } catch {
        this.logger.warn(`result file of job ${jobId} was not deleted; the next pass retries`);
        isGone = false;
      }
    }
    if (isGone) await this.volume.removeJobDirectory(HIGHLIGHT_CLIPS_DIRECTORY, jobId);
    return isGone;
  }
}
