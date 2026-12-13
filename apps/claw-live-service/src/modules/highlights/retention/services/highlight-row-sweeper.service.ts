import {
  Inject,
  Injectable,
  type OnModuleDestroy,
  type OnModuleInit,
  Optional,
} from '@nestjs/common';

import { currentRoleRunsHighlightPublishing } from '../../../../common/utilities/live-role.utility';
import { HIGHLIGHT_CLIP_STORE_PORT } from '../../contracts/constants/highlight-tokens.constants';
import { HIGHLIGHT_CLIPS_DIRECTORY } from '../../contracts/constants/highlight-storage.constants';
import type { ClipStorePort } from '../../contracts/ports/highlight-clip-store.port';
import { highlightQuotaDay } from '../../contracts/utilities/highlight-quota-day.utility';
import {
  HIGHLIGHT_OAUTH_STATE_GRACE_MS,
  HIGHLIGHT_ORPHAN_MIN_AGE_MS,
  HIGHLIGHT_QUOTA_DAY_KEEP_MS,
  HIGHLIGHT_ROW_SWEEP_LOCK_KEY,
  HIGHLIGHT_STUCK_DELETE_MS,
  HIGHLIGHT_SWEEP_BATCH,
  HIGHLIGHT_SWEEP_INTERVAL_MS,
} from '../constants/highlight-retention.constants';
import { HighlightSweepRepository } from '../repositories/highlight-sweep.repository';
import type { HighlightRetentionCutoffs } from '../types/highlight-retention.types';
import { HighlightDirectorySweepService } from './highlight-directory-sweep.service';
import { HighlightJobPurgeService } from './highlight-job-purge.service';
import { HighlightSweepRunnerService } from './highlight-sweep-runner.service';

/**
 * The rows and the clip volume (LIVE_ROLE api and all): files of deleted clips, jobs past 90 days,
 * deletions nobody finished, old sign-in states and upload counters, and clip directories of
 * deleted jobs. Expired results are HighlightResultWipeService's, expired pauses the engine's.
 */
@Injectable()
export class HighlightRowSweeperService implements OnModuleInit, OnModuleDestroy {
  private timer: NodeJS.Timeout | undefined;
  private running = false;

  constructor(
    private readonly runner: HighlightSweepRunnerService,
    private readonly repository: HighlightSweepRepository,
    private readonly purge: HighlightJobPurgeService,
    private readonly directories: HighlightDirectorySweepService,
    @Optional()
    @Inject(HIGHLIGHT_CLIP_STORE_PORT)
    private readonly store?: ClipStorePort,
  ) {}

  onModuleInit(): void {
    if (!currentRoleRunsHighlightPublishing()) return;
    this.timer = setInterval(() => void this.tick(), HIGHLIGHT_SWEEP_INTERVAL_MS);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    clearInterval(this.timer);
    this.timer = undefined;
  }

  async tick(now: Date = new Date()): Promise<number> {
    if (this.running) return 0;
    this.running = true;
    try {
      const cutoffs = await this.runner.cutoffs(now);
      return await this.runner.runLocked(HIGHLIGHT_ROW_SWEEP_LOCK_KEY, [
        { name: 'clip files', run: () => this.removeClipFiles(cutoffs) },
        { name: 'old jobs', run: () => this.purgeOldJobs(cutoffs) },
        { name: 'unfinished deletions', run: () => this.finishDeletions(now) },
        { name: 'sign-in states', run: () => this.removeOauthStates(now) },
        { name: 'upload counters', run: () => this.removeQuotaDays(now) },
        { name: 'continue counters', run: () => this.removeJobContinues(now) },
        {
          name: 'deleted clip folders',
          run: () =>
            this.directories.removeTombstoned(
              HIGHLIGHT_CLIPS_DIRECTORY,
              cutoffs,
              new Date(now.getTime() - HIGHLIGHT_ORPHAN_MIN_AGE_MS),
            ),
        },
      ]);
    } finally {
      this.running = false;
    }
  }

  private async removeClipFiles(cutoffs: HighlightRetentionCutoffs): Promise<number> {
    if (this.store === undefined) return 0;
    let removed = 0;
    for (const asset of await this.repository.findDueClipAssets(cutoffs, HIGHLIGHT_SWEEP_BATCH)) {
      // A file that cannot be removed stays due and is tried again next pass.
      const gone = await this.store.delete(asset.relativePath).then(
        () => true,
        () => false,
      );
      if (gone) {
        await this.repository.markAssetsDeleted([asset.id], cutoffs.now);
        removed += 1;
      }
    }
    return removed;
  }

  private async purgeOldJobs(cutoffs: HighlightRetentionCutoffs): Promise<number> {
    const endedBefore = cutoffs.jobsEndedBefore;
    if (endedBefore === null) return 0;
    const ids = await this.repository.findJobsPastRetention(endedBefore, HIGHLIGHT_SWEEP_BATCH);
    let purged = 0;
    for (const id of ids) {
      if (await this.purge.erase(id, this.repository.retiredJobs(endedBefore))) purged += 1;
    }
    return purged;
  }

  private async finishDeletions(now: Date): Promise<number> {
    const requestedBefore = new Date(now.getTime() - HIGHLIGHT_STUCK_DELETE_MS);
    const ids = await this.repository.findStuckDeletes(requestedBefore, now, HIGHLIGHT_SWEEP_BATCH);
    let purged = 0;
    for (const id of ids) {
      if (await this.purge.erase(id, this.repository.stuckDeletes(requestedBefore, now))) {
        purged += 1;
      }
    }
    return purged;
  }

  private removeOauthStates(now: Date): Promise<number> {
    return this.repository.deleteOauthStates(
      new Date(now.getTime() - HIGHLIGHT_OAUTH_STATE_GRACE_MS),
    );
  }

  private removeQuotaDays(now: Date): Promise<number> {
    const keepFrom = new Date(now.getTime() - HIGHLIGHT_QUOTA_DAY_KEEP_MS);
    return this.repository.deleteUserQuotaDays(highlightQuotaDay(keepFrom));
  }

  /** Kept as long as the upload counters: the daily limit reads only today's rows. */
  private removeJobContinues(now: Date): Promise<number> {
    return this.repository.deleteJobContinues(
      new Date(now.getTime() - HIGHLIGHT_QUOTA_DAY_KEEP_MS),
    );
  }
}
