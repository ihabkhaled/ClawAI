import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { CachedSettingsReader } from '@claw/shared-settings';
import { BusinessException, EntityNotFoundException } from '../../../common/errors';
import { FilesService } from '../../files/services/files.service';
import { FILE_MANAGE_DESCENDANT_MAX_DEPTH } from '../constants/file-manage.constants';
import {
  type FileManageDeleteConfirmDto,
  type FileManageDeletePreviewDto,
  type FileManageSearchDto,
} from '../dto/file-manage.dto';
import { FileManageErrorCode } from '../enums/file-manage-error-code.enum';
import { FileManageDeleteStatus, FileManageResultStatus } from '../enums/file-manage-status.enum';
import { FileManageRepository } from '../repositories/file-manage.repository';
import { PendingFileDeleteRepository } from '../repositories/pending-file-delete.repository';
import { fileManageSettings } from '../settings/file-manage.settings';
import {
  type FileManageCriteria,
  type FileManageDeleteItem,
  type FileManageDeletePreview,
  type FileManageDeleteResult,
  type FileManageRow,
  type FileManageSearchResult,
} from '../types/file-manage.types';
import { toFileManageItem } from '../utilities/file-manage-item.utility';
import { foldFileName, matchesFileQuery } from '../utilities/file-manage-query.utility';

/**
 * Search and delete of a user's own files, asked from chat. A delete is two steps: `preview` names
 * exactly what would go and hands out a single-use token, `confirm` deletes those files and no
 * others. A name that matches several files is never resolved by guessing.
 */
@Injectable()
export class FileManageService {
  private readonly logger = new Logger(FileManageService.name);

  constructor(
    private readonly repository: FileManageRepository,
    private readonly pending: PendingFileDeleteRepository,
    private readonly filesService: FilesService,
    private readonly settings: CachedSettingsReader,
  ) {}

  async search(dto: FileManageSearchDto): Promise<FileManageSearchResult> {
    this.assertEnabled();
    const max = this.settings.get(fileManageSettings.fileManageSearchMaxResults);
    const { rows, complete } = await this.matching(dto);
    return {
      items: rows.slice(0, max).map(toFileManageItem),
      hasMore: !complete || rows.length > max,
    };
  }

  async preview(dto: FileManageDeletePreviewDto): Promise<FileManageDeletePreview> {
    this.assertEnabled();
    if (dto.fileIds !== undefined) {
      return this.askToConfirm(dto.userId, await this.requireOwned(dto.userId, dto.fileIds));
    }
    const query = dto.query ?? '';
    const { rows, complete } = await this.matching({ userId: dto.userId, query });
    const exact = rows.filter((row) => foldFileName(row.filename) === foldFileName(query));
    const candidates = exact.length > 0 ? exact : rows;
    if (complete && candidates.length === 1) {
      return this.askToConfirm(dto.userId, candidates);
    }
    if (complete && candidates.length === 0) {
      return { status: FileManageDeleteStatus.NOT_FOUND };
    }
    const max = this.settings.get(fileManageSettings.fileManageSearchMaxResults);
    return {
      status: FileManageDeleteStatus.CHOOSE,
      items: candidates.slice(0, max).map(toFileManageItem),
      hasMore: !complete || candidates.length > max,
    };
  }

  async confirm(dto: FileManageDeleteConfirmDto): Promise<FileManageDeleteResult> {
    this.assertEnabled();
    const found = await this.pending.find(dto.confirmationToken);
    if (found !== null && found.userId !== dto.userId) {
      throw new EntityNotFoundException('Confirmation', 'requested');
    }
    if (found === null || !(await this.pending.consume(dto.confirmationToken, found))) {
      throw new BusinessException(
        'This delete request has expired or was already used. Ask again.',
        FileManageErrorCode.EXPIRED,
        HttpStatus.GONE,
      );
    }
    return this.deleteListed(dto.userId, found.fileIds);
  }

  private assertEnabled(): void {
    if (!this.settings.get(fileManageSettings.fileManageEnabled)) {
      throw new BusinessException(
        'Searching and deleting files from chat is switched off',
        FileManageErrorCode.ENGINE_UNAVAILABLE,
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }
  }

  private async matching(
    criteria: FileManageCriteria,
  ): Promise<{ rows: FileManageRow[]; complete: boolean }> {
    const scanMax = this.settings.get(fileManageSettings.fileManageScanMaxRows);
    const read = await this.repository.search(criteria, scanMax + 1);
    const { query } = criteria;
    const rows =
      query === undefined ? read : read.filter((row) => matchesFileQuery(row.filename, query));
    return { rows: rows.slice(0, scanMax), complete: read.length <= scanMax };
  }

  /** One id that is not this user's refuses the whole request, as if it did not exist. */
  private async requireOwned(userId: string, fileIds: readonly string[]): Promise<FileManageRow[]> {
    const ids = [...new Set(fileIds)];
    const max = this.settings.get(fileManageSettings.fileManageDeleteMaxFiles);
    if (ids.length > max) {
      throw new BusinessException(
        `At most ${String(max)} files can be deleted at once; ${String(ids.length)} were named`,
        FileManageErrorCode.LIMIT_EXCEEDED,
        HttpStatus.UNPROCESSABLE_ENTITY,
        { limit: max, got: ids.length },
      );
    }
    const rows = await this.repository.findOwned(userId, ids);
    const known = new Set(rows.map((row) => row.id));
    const missing = ids.find((id) => !known.has(id));
    if (missing !== undefined) {
      throw new EntityNotFoundException('File', missing);
    }
    return rows;
  }

  private async askToConfirm(
    userId: string,
    rows: readonly FileManageRow[],
  ): Promise<FileManageDeletePreview> {
    const items = await Promise.all(rows.map((row) => this.toDeleteItem(userId, row)));
    const ttl = this.settings.get(fileManageSettings.fileManageConfirmTtlSeconds);
    const confirmationToken = await this.pending.save(
      { userId, fileIds: rows.map((row) => row.id) },
      ttl,
    );
    return {
      status: FileManageDeleteStatus.NEEDS_CONFIRM,
      items,
      confirmationToken,
      expiresInSeconds: ttl,
    };
  }

  private async toDeleteItem(userId: string, row: FileManageRow): Promise<FileManageDeleteItem> {
    let parents = [row.id];
    let extractedFiles = 0;
    for (
      let depth = 0;
      depth < FILE_MANAGE_DESCENDANT_MAX_DEPTH && parents.length > 0;
      depth += 1
    ) {
      parents = await this.repository.findChildIds(userId, parents);
      extractedFiles += parents.length;
    }
    return { ...toFileManageItem(row), extractedFiles };
  }

  /** One after the other, through the ordinary delete (bytes, chunks, row, FILE_DELETED event). */
  private async deleteListed(
    userId: string,
    fileIds: readonly string[],
  ): Promise<FileManageDeleteResult> {
    // Names are read first: deleting an archive also removes a listed file that came out of it.
    const rows = await this.repository.findOwned(userId, fileIds);
    const present = new Map(rows.map((row) => [row.id, row.filename]));
    const result: FileManageDeleteResult = {
      status: FileManageResultStatus.DELETED,
      deleted: [],
      alreadyGone: fileIds.filter((id) => !present.has(id)),
      failed: [],
    };
    for (const [fileId, filename] of present) {
      try {
        await this.filesService.deleteFile(fileId, userId);
        result.deleted.push({ fileId, filename });
      } catch (error: unknown) {
        if (error instanceof EntityNotFoundException) {
          result.deleted.push({ fileId, filename });
        } else {
          this.logger.warn(`deleteListed: fileId=${fileId} not deleted`);
          result.failed.push({ fileId, filename });
        }
      }
    }
    if (result.failed.length > 0) {
      result.status =
        result.deleted.length > 0 ? FileManageResultStatus.PARTIAL : FileManageResultStatus.FAILED;
    }
    this.logger.log(
      `deleteListed: deleted=${String(result.deleted.length)} failed=${String(result.failed.length)} gone=${String(result.alreadyGone.length)}`,
    );
    return result;
  }
}
