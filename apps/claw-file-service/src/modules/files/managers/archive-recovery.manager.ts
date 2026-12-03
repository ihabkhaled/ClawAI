import { Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import { FileIngestionStatus } from '../../../generated/prisma';
import {
  ARCHIVE_RECOVERY_BATCH_SIZE,
  ARCHIVE_RECOVERY_MAX_BATCHES,
} from '../constants/archive-recovery.constants';
import { EXTRACTION_INTERRUPTED_MESSAGE } from '../constants/file-processing.constants';
import { FilesRepository } from '../repositories/files.repository';
import { type FileRow } from '../types/files.types';
import { ZipExpansionManager } from './zip-expansion.manager';

/**
 * Takes up the archives a restart left PENDING. They wait for their turn in memory only, so nothing
 * else would ever look at them again.
 *
 * Safe against a second expansion: PENDING is written before PROCESSING, so a PENDING archive was
 * never opened (one that has files anyway is closed, not reopened), only rows older than this
 * process are taken, and an archive that kills the process while it is open is PROCESSING by then,
 * so it is not taken up again. This relies on file-service running as one replica.
 */
@Injectable()
export class ArchiveRecoveryManager implements OnApplicationBootstrap {
  private readonly logger = new Logger(ArchiveRecoveryManager.name);

  constructor(
    private readonly filesRepository: FilesRepository,
    private readonly zipExpansionManager: ZipExpansionManager,
  ) {}

  /** Not awaited: an expansion can take minutes and the service must start meanwhile. */
  onApplicationBootstrap(): void {
    void this.recover(new Date());
  }

  /** One archive at a time, at most BATCH_SIZE * MAX_BATCHES of them. Never throws. */
  async recover(startedAt: Date): Promise<void> {
    const taken: string[] = [];
    try {
      for (let batch = 0; batch < ARCHIVE_RECOVERY_MAX_BATCHES; batch += 1) {
        const stranded = await this.filesRepository.findPendingArchives(
          startedAt,
          taken,
          ARCHIVE_RECOVERY_BATCH_SIZE,
        );
        if (stranded.length === 0) {
          break;
        }
        for (const file of stranded) {
          taken.push(file.id);
          await this.recoverOne(file);
        }
      }
      if (taken.length > 0) {
        this.logger.log(`recover: took up ${String(taken.length)} waiting archive(s)`);
      }
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'unknown error';
      this.logger.error(`recover: failed — ${message}`);
    }
  }

  private async recoverOne(file: FileRow): Promise<void> {
    try {
      // An archive inside an archive belongs to its parent's turn and its byte budget, which ended
      // with the process; so does one that somehow already has files.
      if (
        file.parentFileId !== null ||
        (await this.filesRepository.countArchiveChildren(file.id)) > 0
      ) {
        await this.filesRepository.saveExtractionResult(file.id, {
          extractedText: null,
          extractionError: EXTRACTION_INTERRUPTED_MESSAGE,
          status: FileIngestionStatus.FAILED,
        });
        return;
      }
      await this.zipExpansionManager.expandArchive(file);
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'unknown error';
      this.logger.error(`recoverOne: fileId=${file.id} not recovered — ${message}`);
    }
  }
}
