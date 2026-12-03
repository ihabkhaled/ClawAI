import { Inject, Injectable, Logger } from '@nestjs/common';

import { HighlightUploadStatus } from '../../../../generated/prisma';
import type { HighlightUploadPort } from '../../contracts/ports/highlight-upload.port';
import { highlightUploadDirectory } from '../../contracts/utilities/highlight-upload-path.utility';
import { HIGHLIGHT_MEDIA_ROOT } from '../../media/constants/highlight-media.constants';
import { HighlightKeyedQueueService } from '../../shared/services/highlight-keyed-queue.service';
import { HighlightUploadFilesAdapter } from '../adapters/highlight-upload-files.adapter';
import { HighlightUploadRepository } from '../repositories/highlight-upload.repository';

/**
 * What jobs and retention ask of the upload package (ADR-254). Removing is idempotent and keyed by
 * the upload's own queue, so it never races a chunk that is still being written.
 */
@Injectable()
export class HighlightUploadPortService implements HighlightUploadPort {
  private readonly logger = new Logger(HighlightUploadPortService.name);

  constructor(
    @Inject(HIGHLIGHT_MEDIA_ROOT) private readonly root: string,
    private readonly repository: HighlightUploadRepository,
    private readonly files: HighlightUploadFilesAdapter,
    private readonly queue: HighlightKeyedQueueService,
  ) {}

  async isUsable(userId: string, uploadId: string): Promise<boolean> {
    const row = await this.repository.findOwned(userId, uploadId);
    // READY and scanned: a row the isolated check did not clear is never usable.
    const isChecked = row?.status === HighlightUploadStatus.READY && row.scannedAt !== null;
    return isChecked && (await this.repository.jobOf(row.id)) === null;
  }

  uploadOfJob(jobId: string): Promise<string | null> {
    return this.repository.uploadIdOfJob(jobId);
  }

  /** Every file first, then every row; a folder that cannot be removed keeps its row and throws. */
  async purgeUser(userId: string): Promise<void> {
    let failed = 0;
    for (const { id } of await this.repository.idsOfUser(userId)) {
      const gone = await this.removeFolder(id);
      if (gone) await this.repository.deleteRow(id);
      else failed += 1;
    }
    if (failed > 0) throw new Error('HIGHLIGHT_UPLOAD_PURGE_INCOMPLETE');
  }

  /** The file and the row: used when the job that read the upload is deleted. */
  async remove(uploadId: string): Promise<void> {
    if (await this.removeFolder(uploadId)) await this.repository.deleteRow(uploadId);
  }

  private async removeFolder(uploadId: string): Promise<boolean> {
    const directory = highlightUploadDirectory(this.root, uploadId);
    if (directory === null) return true;
    try {
      await this.queue.serialize(uploadId, () => this.files.removeDirectory(directory));
      return true;
    } catch {
      this.logger.error(`upload ${uploadId}: the folder was not removed`);
      return false;
    }
  }
}
