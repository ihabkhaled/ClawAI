import {
  Inject,
  Injectable,
  type OnModuleDestroy,
  type OnModuleInit,
  Optional,
} from '@nestjs/common';

import { currentRoleRunsHighlightEngine } from '../../../../common/utilities/live-role.utility';
import { HIGHLIGHT_WORK_DIRECTORY } from '../../contracts/constants/highlight-storage.constants';
import { HIGHLIGHT_MEDIA_WORKSPACE_PORT } from '../../contracts/constants/highlight-tokens.constants';
import type { MediaWorkspacePort } from '../../contracts/ports/highlight-media-workspace.port';
import { HIGHLIGHT_WORK_ASSET_KINDS } from '../../jobs/constants/highlight-job.constants';
import {
  HIGHLIGHT_ORPHAN_MIN_AGE_MS,
  HIGHLIGHT_SWEEP_BATCH,
  HIGHLIGHT_WORK_SWEEP_INTERVAL_MS,
  HIGHLIGHT_WORK_SWEEP_LOCK_KEY,
} from '../constants/highlight-retention.constants';
import { HighlightSweepRepository } from '../repositories/highlight-sweep.repository';
import type {
  HighlightDueAsset,
  HighlightRetentionCutoffs,
} from '../types/highlight-retention.types';
import { HighlightDirectorySweepService } from './highlight-directory-sweep.service';
import { HighlightSweepRunnerService } from './highlight-sweep-runner.service';

/**
 * The work volume (LIVE_ROLE highlight-worker and all, because only the worker has it): source,
 * audio and frames once their time is over (24 h at most, and never longer than the job's results,
 * ADR-249), directories of deleted jobs, and partial files of lost leases.
 */
@Injectable()
export class HighlightWorkSweeperService implements OnModuleInit, OnModuleDestroy {
  private timer: NodeJS.Timeout | undefined;
  private running = false;

  constructor(
    private readonly runner: HighlightSweepRunnerService,
    private readonly repository: HighlightSweepRepository,
    private readonly directories: HighlightDirectorySweepService,
    @Optional()
    @Inject(HIGHLIGHT_MEDIA_WORKSPACE_PORT)
    private readonly workspace?: MediaWorkspacePort,
  ) {}

  onModuleInit(): void {
    if (!currentRoleRunsHighlightEngine()) return;
    this.timer = setInterval(() => void this.tick(), HIGHLIGHT_WORK_SWEEP_INTERVAL_MS);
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
      const before = new Date(now.getTime() - HIGHLIGHT_ORPHAN_MIN_AGE_MS);
      return await this.runner.runLocked(HIGHLIGHT_WORK_SWEEP_LOCK_KEY, [
        { name: 'source files', run: () => this.removeSourceFiles(cutoffs) },
        {
          name: 'dead work folders',
          run: () => this.directories.removeDeadWork(HIGHLIGHT_WORK_DIRECTORY, cutoffs, before),
        },
        {
          name: 'stale partial files',
          run: () =>
            this.directories.removeStalePartials(HIGHLIGHT_WORK_DIRECTORY, cutoffs, before),
        },
      ]);
    } finally {
      this.running = false;
    }
  }

  private async removeSourceFiles(cutoffs: HighlightRetentionCutoffs): Promise<number> {
    if (this.workspace === undefined) return 0;
    const due = await this.repository.findDueWorkAssets(cutoffs, HIGHLIGHT_SWEEP_BATCH);
    let removed = 0;
    for (const [jobId, assets] of this.byJob(due)) {
      const gone = await this.workspace.removeJobFiles(jobId, HIGHLIGHT_WORK_ASSET_KINDS).then(
        () => true,
        () => false,
      );
      if (gone) {
        await this.repository.markAssetsDeleted(
          assets.map((asset) => asset.id),
          cutoffs.now,
        );
        removed += assets.length;
      }
    }
    return removed;
  }

  private byJob(assets: readonly HighlightDueAsset[]): Map<string, HighlightDueAsset[]> {
    const grouped = new Map<string, HighlightDueAsset[]>();
    for (const asset of assets) {
      grouped.set(asset.jobId, [...(grouped.get(asset.jobId) ?? []), asset]);
    }
    return grouped;
  }
}
