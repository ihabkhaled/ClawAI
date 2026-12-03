import { Injectable, Logger } from '@nestjs/common';
import { OUTSIDE_STORAGE_ROOT_MESSAGE } from '../../../common/constants/file-storage.constants';
import { deleteFile } from '../../../common/utilities';
import { FileChunksRepository } from '../repositories/file-chunks.repository';
import { FilesRepository } from '../repositories/files.repository';
import { type RemovableFile } from '../types/file-removal.types';

/**
 * The ONE way a stored file is removed. Every file extracted from it (and from those, for an archive
 * inside an archive) goes with it: `parent_file_id` has no database cascade, and a cascade could not
 * remove bytes or publish events anyway.
 */
@Injectable()
export class FileRemovalManager {
  private readonly logger = new Logger(FileRemovalManager.name);

  constructor(
    private readonly filesRepository: FilesRepository,
    private readonly fileChunksRepository: FileChunksRepository,
  ) {}

  /**
   * Removes the descendants first and the file last, so after a failure the parent still leads to
   * what is left and a retry finishes. `onRemoved` runs once per row this call removed. The caller
   * checks who may remove `root`; only rows of the same owner are followed.
   */
  async removeTree(root: RemovableFile, onRemoved?: (file: RemovableFile) => void): Promise<void> {
    // From here no new entry can be linked to this row (`createExtractedChild`).
    await this.filesRepository.markForRemoval(root.id);
    const children = await this.filesRepository.findChildrenForRemoval(root.id, root.userId);
    for (const child of children) {
      await this.removeTree(child, onRemoved);
    }
    this.removeStoredCopy(root);
    await this.fileChunksRepository.deleteByFileId(root.id);
    if (await this.filesRepository.deleteIfPresent(root.id)) {
      onRemoved?.(root);
    }
  }

  /**
   * A missing copy is already done. A real disk error is thrown, so the row stays and can be retried.
   * A path outside the storage root (archive entries stored on tmpfs by old releases) holds nothing
   * to delete, and must not make the row undeletable.
   */
  private removeStoredCopy(file: RemovableFile): void {
    try {
      deleteFile(file.storagePath);
    } catch (error: unknown) {
      if (!(error instanceof Error) || error.message !== OUTSIDE_STORAGE_ROOT_MESSAGE) {
        this.logger.warn(`removeStoredCopy: fileId=${file.id} disk copy not deleted`);
        throw error;
      }
      this.logger.warn(`removeStoredCopy: fileId=${file.id} path is outside the storage root`);
    }
  }
}
