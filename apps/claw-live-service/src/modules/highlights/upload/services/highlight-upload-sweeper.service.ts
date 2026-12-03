import { HighlightErrorCode } from '@claw/shared-types';
import {
  Inject,
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';

import { currentRoleRunsHighlightPublishing } from '../../../../common/utilities/live-role.utility';
import { HighlightUploadStatus } from '../../../../generated/prisma';
import {
  highlightUploadDirectory,
  highlightUploadsRoot,
} from '../../contracts/utilities/highlight-upload-path.utility';
import { HIGHLIGHT_MEDIA_ROOT } from '../../media/constants/highlight-media.constants';
import { HighlightKeyedQueueService } from '../../shared/services/highlight-keyed-queue.service';
import { HighlightUploadFilesAdapter } from '../adapters/highlight-upload-files.adapter';
import {
  HIGHLIGHT_UPLOAD_ABANDON_MS,
  HIGHLIGHT_UPLOAD_MAX_AGE_MS,
  HIGHLIGHT_UPLOAD_ORPHAN_MIN_AGE_MS,
  HIGHLIGHT_UPLOAD_ROW_KEEP_MS,
  HIGHLIGHT_UPLOAD_SWEEP_BATCH,
  HIGHLIGHT_UPLOAD_SWEEP_INTERVAL_MS,
  HIGHLIGHT_UPLOAD_UNTOUCHED_ABANDON_MS,
  HIGHLIGHT_UPLOAD_VALIDATING_STUCK_MS,
} from '../constants/highlight-upload.constants';
import { HighlightUploadRepository } from '../repositories/highlight-upload.repository';
import type { HighlightUploadRow } from '../types/highlight-upload.types';

/**
 * Keeps the upload volume honest (LIVE_ROLE api and all; every step is idempotent, so two replicas
 * running it at once only do the same work twice):
 *  - an upload that never received a chunk is dropped after 10 minutes;
 *  - an upload nobody touched for an hour, and a checked file no job took in an hour, is dropped;
 *  - an upload still receiving a day after it began is dropped;
 *  - a check no worker finished (none alive, or a scanner that never answered) is refused;
 *  - the file of a refused upload (an infected one included) is deleted: the worker's volume is read-only, so
 *    this is the only place a refused file is removed;
 *  - the file of an upload whose job copied it, ended or was deleted is removed (the job's own copy
 *    is the worker's and goes with the job);
 *  - a folder with no row is removed once it is an hour old;
 *  - rows are kept three days after their file is gone, so the daily cap can count them.
 */
@Injectable()
export class HighlightUploadSweeperService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(HighlightUploadSweeperService.name);
  private timer: NodeJS.Timeout | undefined;
  private running = false;

  constructor(
    @Inject(HIGHLIGHT_MEDIA_ROOT) private readonly root: string,
    private readonly repository: HighlightUploadRepository,
    private readonly files: HighlightUploadFilesAdapter,
    private readonly queue: HighlightKeyedQueueService,
  ) {}

  onModuleInit(): void {
    if (!currentRoleRunsHighlightPublishing()) return;
    this.timer = setInterval(() => void this.tick(), HIGHLIGHT_UPLOAD_SWEEP_INTERVAL_MS);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    clearInterval(this.timer);
    this.timer = undefined;
  }

  /** One pass; the number of things it changed. A failing step never stops the others. */
  async tick(now: Date = new Date()): Promise<number> {
    if (this.running) return 0;
    this.running = true;
    try {
      let changed = 0;
      for (const step of [
        () => this.dropUntouched(now),
        () => this.dropAbandoned(now),
        () => this.dropTooOld(now),
        () => this.refuseStuckChecks(now),
        () => this.removeRefusedFiles(now),
        () => this.releaseUsedFiles(),
        () => this.removeOrphanFolders(now),
        () =>
          this.repository.deleteRowsOlderThan(
            new Date(now.getTime() - HIGHLIGHT_UPLOAD_ROW_KEEP_MS),
          ),
      ]) {
        changed += await step().catch(() => {
          this.logger.warn('an upload sweep step failed');
          return 0;
        });
      }
      return changed;
    } finally {
      this.running = false;
    }
  }

  /** The row first, only if it is still empty and still idle; the folder only when that won. */
  private async dropUntouched(now: Date): Promise<number> {
    const cutoff = new Date(now.getTime() - HIGHLIGHT_UPLOAD_UNTOUCHED_ABANDON_MS);
    let dropped = 0;
    for (const row of await this.repository.untouchedSince(cutoff, HIGHLIGHT_UPLOAD_SWEEP_BATCH)) {
      if (!(await this.repository.expireUntouched(row.id, row.received, cutoff))) continue;
      const directory = highlightUploadDirectory(this.root, row.id);
      if (directory !== null) {
        await this.queue.serialize(row.id, () => this.files.removeDirectory(directory));
      }
      dropped += 1;
    }
    return dropped;
  }

  private async dropAbandoned(now: Date): Promise<number> {
    const cutoff = new Date(now.getTime() - HIGHLIGHT_UPLOAD_ABANDON_MS);
    const rows = await this.repository.idleSince(
      [HighlightUploadStatus.UPLOADING, HighlightUploadStatus.READY],
      cutoff,
      HIGHLIGHT_UPLOAD_SWEEP_BATCH,
    );
    let dropped = 0;
    for (const row of rows) {
      // A checked file a job reads is not abandoned: the next step releases it when it is used.
      if (
        row.status === HighlightUploadStatus.READY &&
        (await this.repository.jobOf(row.id)) !== null
      ) {
        continue;
      }
      await this.end(row, HighlightUploadStatus.EXPIRED);
      dropped += 1;
    }
    return dropped;
  }

  /** A slow trickle of chunks keeps an upload "touched" for ever; its age does not. */
  private async dropTooOld(now: Date): Promise<number> {
    const cutoff = new Date(now.getTime() - HIGHLIGHT_UPLOAD_MAX_AGE_MS);
    const rows = await this.repository.uploadingStartedBefore(cutoff, HIGHLIGHT_UPLOAD_SWEEP_BATCH);
    for (const row of rows) await this.end(row, HighlightUploadStatus.EXPIRED);
    return rows.length;
  }

  private async refuseStuckChecks(now: Date): Promise<number> {
    const cutoff = new Date(now.getTime() - HIGHLIGHT_UPLOAD_VALIDATING_STUCK_MS);
    const rows = await this.repository.staleChecks(cutoff, HIGHLIGHT_UPLOAD_SWEEP_BATCH);
    for (const row of rows) {
      await this.end(row, HighlightUploadStatus.REJECTED, {
        failureCode: HighlightErrorCode.HIGHLIGHT_UPLOAD_SCAN_UNAVAILABLE,
      });
    }
    return rows.length;
  }

  /** Refused uploads (the worker refuses; it cannot delete): their folders go within a pass. */
  private async removeRefusedFiles(now: Date): Promise<number> {
    const since = new Date(now.getTime() - HIGHLIGHT_UPLOAD_ABANDON_MS);
    let removed = 0;
    for (const row of await this.repository.recentlyRefused(since, HIGHLIGHT_UPLOAD_SWEEP_BATCH)) {
      const directory = highlightUploadDirectory(this.root, row.id);
      if (directory === null || !(await this.files.hasDirectory(directory))) continue;
      await this.queue.serialize(row.id, () => this.files.removeDirectory(directory));
      removed += 1;
    }
    return removed;
  }

  /** READY uploads whose job copied the file, ended, or no longer exists as a waiting job. */
  private async releaseUsedFiles(): Promise<number> {
    let released = 0;
    for (const row of await this.repository.readyRows(HIGHLIGHT_UPLOAD_SWEEP_BATCH)) {
      const job = await this.repository.jobOf(row.id);
      if (job !== null && (job.isEnded || job.hasSourceAsset)) {
        await this.end(row, HighlightUploadStatus.CONSUMED);
        released += 1;
      }
    }
    return released;
  }

  private async removeOrphanFolders(now: Date): Promise<number> {
    const folders = await this.files.folders(highlightUploadsRoot(this.root));
    const old = folders.filter(
      (folder) => now.getTime() - folder.modifiedAt.getTime() >= HIGHLIGHT_UPLOAD_ORPHAN_MIN_AGE_MS,
    );
    const known = await this.repository.existing(old.map((folder) => folder.name));
    let removed = 0;
    for (const folder of old) {
      const directory = highlightUploadDirectory(this.root, folder.name);
      if (known.has(folder.name) || directory === null) continue;
      await this.files.removeDirectory(directory);
      removed += 1;
    }
    return removed;
  }

  private async end(
    row: HighlightUploadRow,
    to: HighlightUploadStatus,
    data: { failureCode?: string } = {},
  ): Promise<void> {
    const directory = highlightUploadDirectory(this.root, row.id);
    if (directory !== null) {
      await this.queue.serialize(row.id, () => this.files.removeDirectory(directory));
    }
    await this.repository.transition(
      row.id,
      [
        HighlightUploadStatus.UPLOADING,
        HighlightUploadStatus.VALIDATING,
        HighlightUploadStatus.READY,
      ],
      to,
      data,
    );
  }
}
