import { Injectable, Logger } from '@nestjs/common';
import { type File, FileIngestionStatus, FilePurpose, Prisma } from '../../../generated/prisma';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { ACCOUNT_WRITE_TRANSACTION_OPTIONS } from '../../../common/constants/account-write.constants';
import { isOwnerDeleted } from '../../../common/utilities/account-lock.utility';
import { escapeLikePattern } from '../../../common/utilities/like-pattern.utility';
import {
  type CreateFileData,
  type FileFilters,
  type FileRow,
  type FileWithChunks,
} from '../types/files.types';
import { type ChildExtractionState } from '../types/archive-manifest.types';
import { type ArchiveExtractionMetadata } from '../types/zip-expansion.types';
import { type ArchiveChildFile, type ArchiveStateRow } from '../types/archive-operation.types';
import {
  type ArchiveChildPath,
  type ArchiveChildRow,
  type ArchiveParentRow,
} from '../types/archive-entries.types';
import { type FindFileOptions, type OwnerFileView } from '../types/owner-file-view.types';
import { type StalePendingOutcome } from '../types/stale-pending.types';
import { type VideoExtractionWrite } from '../types/video-processing.types';
import { ARCHIVE_MIME_TYPES } from '../constants/archive-formats.constants';
import { REMOVAL_REQUESTED_EXPIRY } from '../constants/file-removal.constants';
import { VIDEO_PLACEHOLDER_PREFIX } from '../constants/video-processing.constants';
import { type RemovableFile } from '../types/file-removal.types';
import {
  effectiveIngestionStatusWhere,
  placeholderRowWhere,
} from '../utilities/effective-ingestion-filter.utility';

@Injectable()
export class FilesRepository {
  private readonly logger = new Logger(FilesRepository.name);

  constructor(private readonly prisma: PrismaService) {}

  // Writes on the upload and extraction path never read the stored bytes or text back
  // (2026-11-29). Each used to return the whole row: a 45 MB upload's create, status update
  // and extraction save pulled about 225 MB back through pg into strings no caller read, and
  // six uploads at once peaked the service at about 1.5 GB.

  /** The new row without its stored bytes; null when the owner's account was deleted (ADR-266). */
  async create(data: CreateFileData): Promise<FileRow | null> {
    this.logger.debug(`create: mimeType=${data.mimeType}`);
    return this.prisma.$transaction(async (transaction) => {
      const deleted = await isOwnerDeleted(transaction, data.userId);
      return deleted ? null : transaction.file.create({ data, omit: { content: true } });
    }, ACCOUNT_WRITE_TRANSACTION_OPTIONS);
  }

  findById(id: string): Promise<FileWithChunks | null>;
  /** Metadata alone: neither the stored bytes, the text nor the chunks. */
  findById(id: string, options: FindFileOptions): Promise<OwnerFileView | null>;
  async findById(
    id: string,
    options?: FindFileOptions,
  ): Promise<FileWithChunks | OwnerFileView | null> {
    if (options?.metadataOnly === true) {
      return this.prisma.file.findUnique({
        where: { id },
        omit: { content: true, extractedText: true },
      });
    }
    return this.prisma.file.findUnique({
      where: { id },
      include: { chunks: { orderBy: { chunkIndex: 'asc' } } },
    });
  }

  /** The row with its text, without the stored bytes or the chunks. */
  async findRowById(id: string): Promise<FileRow | null> {
    return this.prisma.file.findUnique({ where: { id }, omit: { content: true } });
  }

  /** Whether the row keeps a base64 copy, asked without reading it. Archive children keep none. */
  async hasStoredContent(id: string): Promise<boolean> {
    const rows = await this.prisma.file.count({ where: { id, content: { not: null } } });
    return rows > 0;
  }

  /** The stored base64 copy alone, for when the copy on disk cannot be read. */
  async findStoredContent(id: string): Promise<string | null> {
    const row = await this.prisma.file.findUnique({ where: { id }, select: { content: true } });
    return row?.content ?? null;
  }

  /**
   * Which of these rows still wait for a transcript or a video document. The database checks the
   * marker, so no text leaves it.
   */
  async findPlaceholderIds(ids: readonly string[]): Promise<Set<string>> {
    if (ids.length === 0) {
      return new Set();
    }
    const rows = await this.prisma.file.findMany({
      where: { AND: [{ id: { in: [...ids] } }, placeholderRowWhere()] },
      select: { id: true },
    });
    return new Set(rows.map((row) => row.id));
  }

  /**
   * One page for the owner's list: never the bytes or the text. A plain text upload is stored whole
   * as both, so one page of large files is hundreds of megabytes.
   */
  async findAll(filters: FileFilters, page: number, limit: number): Promise<OwnerFileView[]> {
    const where = this.buildWhereClause(filters);
    const skip = (page - 1) * limit;

    return this.prisma.file.findMany({
      where,
      skip,
      take: limit,
      orderBy: { createdAt: 'desc' },
      omit: { content: true, extractedText: true },
    });
  }

  async updateIngestionStatus(id: string, status: FileIngestionStatus): Promise<void> {
    await this.prisma.file.update({
      where: { id },
      data: { ingestionStatus: status },
      select: { id: true },
    });
  }

  /**
   * Stores what a language model will actually be shown for this file.
   *
   * Separate from `updateIngestionStatus` because the text and the terminal
   * status must land together: a row that says COMPLETED with no text, or
   * carries text while still PROCESSING, is a state the readers cannot
   * interpret.
   */
  async saveExtractionResult(
    id: string,
    result: {
      extractedText: string | null;
      extractionError: string | null;
      status: FileIngestionStatus;
    },
  ): Promise<void> {
    await this.prisma.file.update({
      where: { id },
      data: {
        extractedText: result.extractedText,
        extractionError: result.extractionError,
        ingestionStatus: result.status,
      },
      select: { id: true },
    });
  }

  /**
   * The ONE write that ends a video job (multimodal batch 7): the timestamped
   * document (or null), the reason, the terminal status and
   * `extractionMetadata.media`, in a single update — rule 42 item 4. A video
   * row carries no archive metadata, so the column is replaced, not merged.
   *
   * CONDITIONAL on the row still being the awaiting placeholder (COMPLETED,
   * `[Video file: …]`, no reason) — the same state `isVideoAwaitingProcessing`
   * reads. A user cancel and the job race through here: whichever lands first
   * wins, so a late job can never overwrite a cancelled result and a cancel
   * can never clobber a document that just landed. Returns whether THIS call
   * wrote the row; the caller publishes its event only when it did.
   */
  async saveVideoExtractionResult(id: string, write: VideoExtractionWrite): Promise<boolean> {
    const { count } = await this.prisma.file.updateMany({
      where: {
        id,
        ingestionStatus: FileIngestionStatus.COMPLETED,
        extractionError: null,
        extractedText: { startsWith: VIDEO_PLACEHOLDER_PREFIX },
      },
      data: {
        extractedText: write.extractedText,
        extractionError: write.extractionError,
        ingestionStatus: write.status,
        extractionMetadata: write.metadata,
      },
    });
    return count === 1;
  }

  /**
   * Rows whose extraction started and never finished.
   *
   * A container restart mid-extraction leaves PROCESSING with nobody to move it,
   * and an unfinished row keeps the file-list poller running indefinitely. The
   * sweeper uses this to close them out.
   */
  async findStaleProcessingBefore(cutoff: Date, limit: number): Promise<File[]> {
    return this.prisma.file.findMany({
      where: { ingestionStatus: 'PROCESSING', updatedAt: { lt: cutoff } },
      take: limit,
      orderBy: { updatedAt: 'asc' },
    });
  }

  /**
   * Ends one row whose job died outside its own handler. Conditional: a row that already reached
   * COMPLETED or FAILED keeps what it has. Returns whether this call wrote.
   */
  async failIfUnfinished(id: string, reason: string): Promise<boolean> {
    const { count } = await this.prisma.file.updateMany({
      where: {
        id,
        ingestionStatus: { in: [FileIngestionStatus.PENDING, FileIngestionStatus.PROCESSING] },
      },
      data: { extractionError: reason, ingestionStatus: FileIngestionStatus.FAILED },
    });
    return count === 1;
  }

  /**
   * Ends rows that were stored and never began extraction: PENDING since before `cutoff`. The
   * process died, or the first status write failed, between the row and the job, or the row came
   * from a path that starts no job and used to leave the column default (published copies and
   * generated images before 2026-11-30), and nothing else would move them while the file-list
   * poller keeps asking.
   *
   * An archive ends FAILED with `archiveReason`: its text is its manifest and none was made. Any
   * other row ends COMPLETED with no text: its bytes were scanned before the row existed and are
   * not read here, and `healLegacyRowIfNeeded` extracts it on first use, as for every legacy row.
   *
   * Bounded by `limit`; each write is conditional on the row still being PENDING, so a row that
   * finished meanwhile is never touched. Reads ids and types only (a row can be 100 MB).
   */
  async settleStalePending(
    cutoff: Date,
    limit: number,
    archiveReason: string,
  ): Promise<StalePendingOutcome> {
    const stale = await this.prisma.file.findMany({
      where: { ingestionStatus: FileIngestionStatus.PENDING, createdAt: { lt: cutoff } },
      select: { id: true, mimeType: true },
      take: limit,
      orderBy: { createdAt: 'asc' },
    });
    const archiveIds = stale
      .filter((row) => ARCHIVE_MIME_TYPES.includes(row.mimeType))
      .map((row) => row.id);
    const otherIds = stale
      .filter((row) => !ARCHIVE_MIME_TYPES.includes(row.mimeType))
      .map((row) => row.id);
    const failed =
      archiveIds.length === 0
        ? { count: 0 }
        : await this.prisma.file.updateMany({
            where: { id: { in: archiveIds }, ingestionStatus: FileIngestionStatus.PENDING },
            data: { extractionError: archiveReason, ingestionStatus: FileIngestionStatus.FAILED },
          });
    const completed =
      otherIds.length === 0
        ? { count: 0 }
        : await this.prisma.file.updateMany({
            where: { id: { in: otherIds }, ingestionStatus: FileIngestionStatus.PENDING },
            data: { ingestionStatus: FileIngestionStatus.COMPLETED },
          });
    return { failed: failed.count, completed: completed.count };
  }

  /**
   * Archives created before `before` that were never opened: no bytes, oldest first. `skipIds` are
   * the ones this run has already taken.
   */
  async findPendingArchives(
    before: Date,
    skipIds: ReadonlyArray<string>,
    limit: number,
  ): Promise<FileRow[]> {
    return this.prisma.file.findMany({
      where: {
        ingestionStatus: FileIngestionStatus.PENDING,
        mimeType: { in: [...ARCHIVE_MIME_TYPES] },
        createdAt: { lt: before },
        id: { notIn: [...skipIds] },
        ...this.notExpiredWhere(),
      },
      omit: { content: true },
      take: limit,
      orderBy: { createdAt: 'asc' },
    });
  }

  /**
   * Video rows still awaiting their job (the `isVideoAwaitingProcessing` state)
   * and untouched since `cutoff` — what the stale-video recovery re-queues.
   */
  async findStaleVideoPlaceholders(cutoff: Date, limit: number): Promise<File[]> {
    return this.prisma.file.findMany({
      where: {
        mimeType: { startsWith: 'video/' },
        ingestionStatus: FileIngestionStatus.COMPLETED,
        extractionError: null,
        extractedText: { startsWith: VIDEO_PLACEHOLDER_PREFIX },
        updatedAt: { lt: cutoff },
      },
      take: limit,
      orderBy: { updatedAt: 'asc' },
    });
  }

  /**
   * Restarts a re-queued placeholder's stale clock, so the next sweep waits a
   * full window before re-queuing it again. Conditional on the row still
   * awaiting its job: a job that just landed is never touched.
   */
  async touchVideoPlaceholder(id: string): Promise<boolean> {
    const { count } = await this.prisma.file.updateMany({
      where: {
        id,
        ingestionStatus: FileIngestionStatus.COMPLETED,
        extractionError: null,
        extractedText: { startsWith: VIDEO_PLACEHOLDER_PREFIX },
      },
      data: { updatedAt: new Date() },
    });
    return count === 1;
  }

  /** Writes `REMOVAL_REQUESTED_EXPIRY`: no entry can be linked to this row from now on. */
  async markForRemoval(id: string): Promise<void> {
    await this.prisma.file.updateMany({
      where: { id },
      data: { retentionExpiresAt: REMOVAL_REQUESTED_EXPIRY },
    });
  }

  /** Every file extracted from `parentFileId` that belongs to the same owner. */
  async findChildrenForRemoval(parentFileId: string, userId: string): Promise<RemovableFile[]> {
    return this.prisma.file.findMany({
      where: { parentFileId, userId },
      select: {
        id: true,
        userId: true,
        filename: true,
        storagePath: true,
        sizeBytes: true,
        retentionExpiresAt: true,
      },
    });
  }

  /** Deletes the row (chunks cascade). False when another removal already did. */
  async deleteIfPresent(id: string): Promise<boolean> {
    const { count } = await this.prisma.file.deleteMany({ where: { id } });
    return count > 0;
  }

  /** Whether the row exists and is neither expired nor being removed. */
  async isLiveRow(id: string): Promise<boolean> {
    const rows = await this.prisma.file.count({ where: { id, ...this.notExpiredWhere() } });
    return rows > 0;
  }

  /**
   * One archive entry, created already linked to its archive; null when the archive is gone or being
   * removed, or its owner's account was deleted. The write on the parent locks its row until commit, so a removal that arrives now waits
   * and then finds this child: no entry can appear after its archive was removed.
   * `archivePath` is the entry's path inside the archive; `filename` is only its basename.
   */
  async createExtractedChild(
    data: CreateFileData,
    parentFileId: string,
    archivePath: string,
  ): Promise<FileRow | null> {
    this.logger.debug(`createExtractedChild: parentFileId=${parentFileId}`);
    return this.prisma.$transaction(async (transaction) => {
      if (await isOwnerDeleted(transaction, data.userId)) {
        return null;
      }
      const { count } = await transaction.file.updateMany({
        where: { id: parentFileId, userId: data.userId, ...this.notExpiredWhere() },
        data: { updatedAt: new Date() },
      });
      if (count === 0) {
        return null;
      }
      return transaction.file.create({
        data: { ...data, parentFileId, isExtracted: true, archivePath },
        omit: { content: true },
      });
    }, ACCOUNT_WRITE_TRANSACTION_OPTIONS);
  }

  /** The next owners that have a file, in id order after `afterUserId`, for the orphan-owner sweep. */
  async findOwnerIdsAfter(afterUserId: string, limit: number): Promise<string[]> {
    const rows = await this.prisma.file.findMany({
      where: { userId: { gt: afterUserId } },
      distinct: ['userId'],
      select: { userId: true },
      orderBy: { userId: 'asc' },
      take: limit,
    });
    return rows.map((row) => row.userId);
  }

  /** The next files of one account in id order, for its purge. */
  async findRemovableByUser(
    userId: string,
    afterId: string,
    limit: number,
  ): Promise<RemovableFile[]> {
    return this.prisma.file.findMany({
      where: { userId, id: { gt: afterId } },
      select: {
        id: true,
        userId: true,
        filename: true,
        storagePath: true,
        sizeBytes: true,
        retentionExpiresAt: true,
      },
      take: limit,
      orderBy: { id: 'asc' },
    });
  }

  /** Every row of one account, archive entries included. */
  async countByOwner(userId: string): Promise<number> {
    return this.prisma.file.count({ where: { userId } });
  }

  private notExpiredWhere(): Prisma.FileWhereInput {
    return { OR: [{ retentionExpiresAt: null }, { retentionExpiresAt: { gt: new Date() } }] };
  }

  /**
   * The extraction outcome of one row, without its chunks or original bytes.
   * The archive manifest reads this once per child to classify it.
   */
  async findExtractionState(id: string): Promise<ChildExtractionState | null> {
    return this.prisma.file.findUnique({
      where: { id },
      select: {
        mimeType: true,
        extractedText: true,
        extractionError: true,
        ingestionStatus: true,
      },
    });
  }

  /** Only the extracted text of one row — what the archive manifest packs. */
  async findExtractedText(id: string): Promise<string | null> {
    const row = await this.prisma.file.findUnique({
      where: { id },
      select: { extractedText: true },
    });
    return row?.extractedText ?? null;
  }

  // Slice C backend 2 — ZIP archive expansion.
  // Records the aggregate extraction outcome on the PARENT archive row
  // (child count, total uncompressed bytes, expansion timestamp, skip counts).
  async recordExtractionMetadata(id: string, metadata: ArchiveExtractionMetadata): Promise<void> {
    this.logger.debug(
      `recordExtractionMetadata: id=${id} children=${String(metadata.childFileCount)} bytes=${String(metadata.totalExtractedBytes)}`,
    );
    // The parent is the archive itself, whose row holds the whole upload as base64.
    await this.prisma.file.update({
      where: { id },
      data: { extractionMetadata: metadata },
      select: { id: true },
    });
  }

  async countAll(filters: FileFilters): Promise<number> {
    const where = this.buildWhereClause(filters);
    return this.prisma.file.count({ where });
  }

  /**
   * How many files were extracted from each of `parentIds`. The file list uses
   * it to mark archive rows; ids with no children are absent from the map.
   */
  async countChildrenByParent(parentIds: ReadonlyArray<string>): Promise<Map<string, number>> {
    const counts = new Map<string, number>();
    if (parentIds.length === 0) {
      return counts;
    }
    const groups = await this.prisma.file.groupBy({
      by: ['parentFileId'],
      where: { parentFileId: { in: [...parentIds] } },
      _count: { _all: true },
    });
    for (const group of groups) {
      if (group.parentFileId !== null) {
        counts.set(group.parentFileId, group._count._all);
      }
    }
    return counts;
  }

  /**
   * The columns a password retry needs: enough to re-run extraction
   * (`storagePath`, `filename`) and enough to enforce the retry cap
   * (`extractionMetadata.passwordAttempts`), without the original bytes or
   * chunks.
   */
  async findForUnlockRetry(id: string): Promise<File | null> {
    return this.prisma.file.findUnique({ where: { id } });
  }

  /** Who owns a file and whether it is an archive waiting for a password. */
  async findArchiveState(id: string): Promise<ArchiveStateRow | null> {
    return this.prisma.file.findUnique({
      where: { id },
      select: {
        userId: true,
        filename: true,
        mimeType: true,
        ingestionStatus: true,
        extractionError: true,
        extractionMetadata: true,
        storagePath: true,
      },
    });
  }

  /** An archive's own row, without its original bytes or chunks. */
  async findArchiveParent(id: string): Promise<ArchiveParentRow | null> {
    return this.prisma.file.findUnique({
      where: { id },
      select: {
        id: true,
        userId: true,
        filename: true,
        extractedText: true,
        extractionError: true,
        ingestionStatus: true,
      },
    });
  }

  /** The files extracted from one archive, in path order, capped at `limit`. */
  async findArchiveChildren(parentFileId: string, limit: number): Promise<ArchiveChildRow[]> {
    return this.prisma.file.findMany({
      where: { parentFileId },
      select: {
        id: true,
        archivePath: true,
        filename: true,
        sizeBytes: true,
        mimeType: true,
        ingestionStatus: true,
      },
      orderBy: { archivePath: 'asc' },
      take: limit,
    });
  }

  /** The path inside the archive of every file already extracted from it, owner-scoped. */
  async findExtractedChildPaths(parentFileId: string, userId: string): Promise<ArchiveChildPath[]> {
    return this.prisma.file.findMany({
      where: { parentFileId, userId },
      select: { id: true, archivePath: true },
      orderBy: { createdAt: 'asc' },
    });
  }

  /** Every file extracted from one archive with where its bytes are, in path order, capped. */
  async findArchiveChildFiles(
    parentFileId: string,
    userId: string,
    limit: number,
  ): Promise<ArchiveChildFile[]> {
    return this.prisma.file.findMany({
      where: { parentFileId, userId },
      select: { id: true, archivePath: true, filename: true, sizeBytes: true, storagePath: true },
      orderBy: { archivePath: 'asc' },
      take: limit,
    });
  }

  async countArchiveChildren(parentFileId: string): Promise<number> {
    return this.prisma.file.count({ where: { parentFileId } });
  }

  // Slice C foundation 3 — file retention sweeper.
  // Returns files whose retentionExpiresAt is strictly older than the cutoff. The
  // limit keeps each sweep tick bounded (so DB row locks stay short and the cron
  // tick never holds the connection longer than necessary).
  async findExpiredBefore(cutoff: Date, limit: number): Promise<File[]> {
    this.logger.debug(`findExpiredBefore: cutoff=${cutoff.toISOString()} limit=${String(limit)}`);
    return this.prisma.file.findMany({
      where: {
        retentionExpiresAt: {
          not: null,
          lt: cutoff,
        },
      },
      take: limit,
      orderBy: { retentionExpiresAt: 'asc' },
    });
  }

  private buildWhereClause(filters: FileFilters): Prisma.FileWhereInput {
    // Top-level rows unless a parent is named: an archive's children are listed
    // under it, not on the page beside it, where 500 of them would fill every
    // page of the list.
    // Library files only: an image mask is part of one edit, not a file the owner
    // keeps. Reads by id (download, content, delete) do not filter on this.
    const where: Prisma.FileWhereInput = {
      userId: filters.userId,
      parentFileId: filters.parentFileId ?? null,
      purpose: FilePurpose.LIBRARY,
    };

    // The status the OWNER sees, not the stored column: a placeholder audio /
    // video row stored COMPLETED is listed under PROCESSING (or FAILED) exactly
    // as the response shows it (rule 42 items 10 + 12). Query-level only.
    if (filters.ingestionStatus !== undefined) {
      where.AND = [effectiveIngestionStatusWhere(filters.ingestionStatus, filters.now)];
    }

    if (filters.search) {
      where.filename = { contains: escapeLikePattern(filters.search), mode: 'insensitive' };
    }

    return where;
  }
}
