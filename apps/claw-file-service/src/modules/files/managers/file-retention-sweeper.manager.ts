// Slice C foundation 3 — file retention sweeper.
//
// Runs on a cron (default 02:00 daily, configurable via FILE_RETENTION_SWEEP_CRON)
// and reaps files whose retentionExpiresAt has passed, through FileRemovalManager
// (the file and everything extracted from it), publishing
// EventPattern.FILE_RETENTION_EXPIRED for each removed row. It also finishes a
// user removal that stopped half way: those rows are marked expired.
//
// Failure model: if a removal fails we LOG and LEAVE the DB row in place. The
// next sweep tick will see the same row and retry; a transient EBUSY/EPERM must
// not strand the rest of the batch.

import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { RabbitMQService } from '@claw/shared-rabbitmq';
import {
  EventPattern,
  type FileDeletedPayload,
  type FileRetentionExpiredPayload,
} from '@claw/shared-types';
import { type File } from '../../../generated/prisma';
import { AppConfig } from '../../../app/config/app.config';
import { FilesRepository } from '../repositories/files.repository';
import {
  EXTRACTION_INTERRUPTED_MESSAGE,
  EXTRACTION_NEVER_STARTED_MESSAGE,
  STALE_PENDING_TIMEOUT_MS,
  STALE_PROCESSING_TIMEOUT_MS,
} from '../constants/file-processing.constants';
import { type RemovableFile } from '../types/file-removal.types';
import { FileRemovalManager } from './file-removal.manager';

@Injectable()
export class FileRetentionSweeperManager {
  private readonly logger = new Logger(FileRetentionSweeperManager.name);

  constructor(
    private readonly filesRepository: FilesRepository,
    private readonly rabbitMQService: RabbitMQService,
    private readonly fileRemovalManager: FileRemovalManager,
  ) {}

  /**
   * Closes out extractions that started and never finished.
   *
   * Extraction runs in-process and unawaited, so a container restart between the
   * PROCESSING write and the terminal write leaves a row with no owner. Nothing
   * else would ever move it, and while any row is PENDING or PROCESSING the file
   * list polls a 4.2 MB endpoint on a loop. Marking it FAILED tells the truth and
   * stops the poll; the user can re-upload.
   *
   * Non-blocking on purpose — a failure here must not stop the retention sweep
   * that is the manager's main job.
   */
  private async reapStaleProcessing(now: Date, limit: number): Promise<void> {
    const cutoff = new Date(now.getTime() - STALE_PROCESSING_TIMEOUT_MS);
    try {
      const stranded = await this.filesRepository.findStaleProcessingBefore(cutoff, limit);
      if (stranded.length === 0) {
        return;
      }
      for (const file of stranded) {
        await this.filesRepository.saveExtractionResult(file.id, {
          extractedText: null,
          extractionError: EXTRACTION_INTERRUPTED_MESSAGE,
          status: 'FAILED',
        });
      }
      this.logger.warn(
        `reapStaleProcessing: closed ${String(stranded.length)} stranded extraction(s) older than ${cutoff.toISOString()}`,
      );
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'Unknown error';
      this.logger.error(`reapStaleProcessing: failed (non-blocking) — ${message}`);
    }
  }

  /**
   * Closes out rows that never began extraction. `reapStaleProcessing` only sees PROCESSING, so a
   * row whose process died between the insert and the first status write stayed PENDING for ever
   * (14 image rows on production, 2026-10-15 to 2026-11-29: published copies and generated images
   * from paths that started no job and left the column default, since fixed). An archive ends FAILED
   * with a stated reason; any other row ends COMPLETED and is read on first use, like a legacy row.
   * The stored bytes were scanned before the row existed and are not read here, so no byte is used
   * without its verdict (rule 73). Bounded by the batch limit; never blocks the retention sweep.
   */
  private async reapStalePending(now: Date, limit: number): Promise<void> {
    const cutoff = new Date(now.getTime() - STALE_PENDING_TIMEOUT_MS);
    try {
      const ended = await this.filesRepository.settleStalePending(
        cutoff,
        limit,
        EXTRACTION_NEVER_STARTED_MESSAGE,
      );
      if (ended.failed + ended.completed > 0) {
        this.logger.warn(
          `reapStalePending: ended ${String(ended.failed)} archive(s) FAILED and ${String(ended.completed)} other row(s) COMPLETED, created before ${cutoff.toISOString()}`,
        );
      }
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'Unknown error';
      this.logger.error(`reapStalePending: failed (non-blocking) — ${message}`);
    }
  }

  // Cron expression is read once at module load (NestJS reads the decorator
  // metadata eagerly). Default '0 2 * * *' = every day at 02:00.
  @Cron(AppConfig.get().FILE_RETENTION_SWEEP_CRON)
  async runSweep(): Promise<void> {
    const cutoff = new Date();
    const limit = AppConfig.get().FILE_RETENTION_SWEEP_BATCH_LIMIT;
    this.logger.debug(
      `runSweep: starting — cutoff=${cutoff.toISOString()} batchLimit=${String(limit)}`,
    );

    await this.reapStaleProcessing(cutoff, limit);
    await this.reapStalePending(cutoff, limit);

    try {
      const expired = await this.filesRepository.findExpiredBefore(cutoff, limit);
      if (expired.length === 0) {
        this.logger.debug('runSweep: no expired files');
        return;
      }
      let reaped = 0;
      for (const file of expired) {
        const ok = await this.reapOne(file);
        if (ok) {
          reaped += 1;
        }
      }
      this.logger.log(
        `runSweep: completed — candidates=${String(expired.length)} reaped=${String(reaped)}`,
      );
    } catch (error) {
      this.logger.error(`runSweep: failed — ${(error as Error).message}`);
    }
  }

  // Returns false when the removal failed (the row stays for the next tick).
  private async reapOne(file: File): Promise<boolean> {
    try {
      await this.fileRemovalManager.removeTree(file, (removed) => this.publishReaped(removed));
    } catch (error) {
      this.logger.error(`reapOne: removal failed fileId=${file.id} — ${(error as Error).message}`);
      return false;
    }
    return true;
  }

  private publishReaped(file: RemovableFile): void {
    const payload: FileRetentionExpiredPayload = {
      fileId: file.id,
      userId: file.userId,
      filename: file.filename,
      retentionExpiresAt: (file.retentionExpiresAt ?? new Date()).toISOString(),
      sizeBytes: file.sizeBytes,
      timestamp: new Date().toISOString(),
    };
    void this.rabbitMQService.publish(EventPattern.FILE_RETENTION_EXPIRED, payload);

    // Slice D backend 3 — also publish the canonical FILE_DELETED with
    // reason='RETENTION' so a single audit-side handler covers every delete
    // path. FILE_RETENTION_EXPIRED is kept for backward compat consumers that
    // already depend on the sweep-specific event.
    const deletedPayload: FileDeletedPayload = {
      fileId: file.id,
      userId: file.userId,
      filename: file.filename,
      deletedBy: 'system',
      reason: 'RETENTION',
      timestamp: new Date().toISOString(),
    };
    void this.rabbitMQService.publish(EventPattern.FILE_DELETED, deletedPayload);

    this.logger.debug(`publishReaped: reaped fileId=${file.id}`);
  }
}
