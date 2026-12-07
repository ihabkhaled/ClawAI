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
import { highlightScanExtraMs } from '../../contracts/utilities/highlight-scan-window.utility';
import {
  highlightUploadDirectory,
  highlightUploadsRoot,
} from '../../contracts/utilities/highlight-upload-path.utility';
import { HIGHLIGHT_MEDIA_ROOT } from '../../media/constants/highlight-media.constants';
import { HighlightKeyedQueueService } from '../../shared/services/highlight-keyed-queue.service';
import { HighlightUploadFilesAdapter } from '../adapters/highlight-upload-files.adapter';
import {
  HIGHLIGHT_UPLOAD_ABANDON_MS,
  HIGHLIGHT_UPLOAD_HOUR_MS,
  HIGHLIGHT_UPLOAD_MAX_AGE_MS,
  HIGHLIGHT_UPLOAD_ORPHAN_MIN_AGE_MS,
  HIGHLIGHT_UPLOAD_ROW_KEEP_MS,
  HIGHLIGHT_UPLOAD_SWEEP_BATCH,
  HIGHLIGHT_UPLOAD_SWEEP_INTERVAL_MS,
  HIGHLIGHT_UPLOAD_UNTOUCHED_ABANDON_MS,
  HIGHLIGHT_UPLOAD_VALIDATING_MAX_MS,
  HIGHLIGHT_UPLOAD_VALIDATING_STUCK_MS,
} from '../constants/highlight-upload.constants';
import { HighlightUploadRepository } from '../repositories/highlight-upload.repository';
import type { HighlightUploadRow } from '../types/highlight-upload.types';
import { HighlightUploadKeepService } from './highlight-upload-keep.service';

/**
 * Keeps the upload volume honest (LIVE_ROLE api and all; every step is idempotent, so two replicas
 * running it at once only do the same work twice):
 *  - an upload that never received a chunk is dropped after 10 minutes;
 *  - a partly received upload nobody touched for `partialUploadRetentionHours` (24 by default), and a
 *    checked file no job took in an hour, is dropped;
 *  - an upload still receiving past its age limit (a day, or that window when longer) is dropped;
 *  - a check no worker finished (none alive, or one a day old) is refused;
 *  - the file of a refused upload (an infected one included) is deleted: the worker's volume is read-only, so
 *    this is the only place a refused file is removed;
 *  - the file of an upload whose job succeeded or is being deleted is removed (the job's own copy
 *    is the worker's and goes with the job); a job that did not succeed keeps it for a retry for the
 *    keep window of `HighlightUploadKeepService` (24 hours by default, ADR-270);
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
    private readonly keep: HighlightUploadKeepService,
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
        () => this.releaseUsedFiles(now),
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

  /**
   * Partly received uploads nobody touched for the kept window (an empty one went after ten minutes).
   * Checked files: `releaseUsedFiles`.
   */
  private async dropAbandoned(now: Date): Promise<number> {
    const cutoff = new Date(now.getTime() - (await this.partialMs()));
    const rows = await this.repository.idleSince(
      [HighlightUploadStatus.UPLOADING],
      cutoff,
      HIGHLIGHT_UPLOAD_SWEEP_BATCH,
    );
    for (const row of rows) await this.end(row, HighlightUploadStatus.EXPIRED);
    return rows.length;
  }

  /** A slow trickle of chunks keeps an upload "touched" for ever; its age does not. */
  private async dropTooOld(now: Date): Promise<number> {
    const ageMs = Math.max(HIGHLIGHT_UPLOAD_MAX_AGE_MS, await this.partialMs());
    const cutoff = new Date(now.getTime() - ageMs);
    const rows = await this.repository.uploadingStartedBefore(cutoff, HIGHLIGHT_UPLOAD_SWEEP_BATCH);
    for (const row of rows) await this.end(row, HighlightUploadStatus.EXPIRED);
    return rows.length;
  }

  private async partialMs(): Promise<number> {
    return (await this.keep.partialHours()) * HIGHLIGHT_UPLOAD_HOUR_MS;
  }

  private async refuseStuckChecks(now: Date): Promise<number> {
    const cutoff = new Date(now.getTime() - HIGHLIGHT_UPLOAD_VALIDATING_STUCK_MS);
    const stale = await this.repository.staleChecks(cutoff, HIGHLIGHT_UPLOAD_SWEEP_BATCH);
    // While a worker holds a check it is alive: that upload and the ones queued behind it are not stuck, however
    // slow the scanner is (each scan has its own bounded wait). A big file also gets longer (ADR-272).
    const working = stale.length > 0 && (await this.repository.hasLiveCheck(now));
    const rows = stale.filter((row) => {
      const queuedAt = (row.checkQueuedAt ?? row.updatedAt).getTime();
      const isTooOld = queuedAt < now.getTime() - HIGHLIGHT_UPLOAD_VALIDATING_MAX_MS;
      const isStuck = !working && queuedAt < cutoff.getTime() - highlightScanExtraMs(row.sizeBytes);
      return isTooOld || isStuck;
    });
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

  /**
   * Every READY upload, page by page (kept files would otherwise fill one page for a day and hide
   * the rest): one no job took in an hour expires, a used one is consumed.
   */
  private async releaseUsedFiles(now: Date): Promise<number> {
    let released = 0;
    let after = '';
    let rows: HighlightUploadRow[];
    do {
      rows = await this.repository.readyRows(HIGHLIGHT_UPLOAD_SWEEP_BATCH, after);
      for (const row of rows) {
        after = row.id;
        const to = await this.releasedAs(row, now);
        if (to === null) continue;
        await this.end(row, to);
        released += 1;
      }
    } while (rows.length === HIGHLIGHT_UPLOAD_SWEEP_BATCH);
    return released;
  }

  /** The status a READY upload ends with now, or null while its file is still wanted. */
  private async releasedAs(
    row: HighlightUploadRow,
    now: Date,
  ): Promise<HighlightUploadStatus | null> {
    const job = await this.repository.jobOf(row.id);
    if (job === null) {
      const idle = now.getTime() - row.updatedAt.getTime() > HIGHLIGHT_UPLOAD_ABANDON_MS;
      return idle ? HighlightUploadStatus.EXPIRED : null;
    }
    if (job.isRetryable) {
      return (await this.keep.isFree(job, now)) ? null : HighlightUploadStatus.CONSUMED;
    }
    return job.isEnded || job.isDeleting ? HighlightUploadStatus.CONSUMED : null;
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
