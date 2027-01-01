import { and, or } from '@prisma/orm-postgres/orm-client';
import { requireRow } from '@claw/shared-utilities';
import { Injectable, Logger } from '@nestjs/common';
import { type File, FileIngestionStatus, FilePurpose } from '../../../generated/prisma';
import { containsPattern } from '../../../common/utilities/like-pattern.utility';
import { FILE_METADATA_COLUMNS, FILE_ROW_COLUMNS } from '../constants/file-columns.constants';
import type { FileCondition } from '../types/file-columns.types';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { ACCOUNT_WRITE_TRANSACTION_OPTIONS } from '../../../common/constants/account-write.constants';
import { isOwnerDeleted } from '../../../common/utilities/account-lock.utility';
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
    return this.prisma.transaction(async (transaction) => {
      const deleted = await isOwnerDeleted(transaction, data.userId);
      return deleted ? null : transaction.orm.public.File.select(...FILE_ROW_COLUMNS).create(data);
    }, ACCOUNT_WRITE_TRANSACTION_OPTIONS);
  }

  findById(id: string): Promise<FileWithChunks | null>;
  /** Metadata alone: neither the stored bytes, the text nor the chunks. */
  findById(id: string, options: FindFileOptions): Promise<OwnerFileView | null>;
  async findById(
    id: string,
    options?: FindFileOptions,
  ): Promise<FileWithChunks | OwnerFileView | null> {
    const row = this.prisma.orm.public.File.where({ id });
    return options?.metadataOnly === true
      ? row.select(...FILE_METADATA_COLUMNS).first()
      : row
          .include('chunks', (chunks) => chunks.orderBy((chunk) => chunk.chunkIndex.asc()))
          .first();
  }

  /** The row with its text, without the stored bytes or the chunks. */
  async findRowById(id: string): Promise<FileRow | null> {
    return this.prisma.orm.public.File.where({ id })
      .select(...FILE_ROW_COLUMNS)
      .first();
  }

  /** Whether the row keeps a base64 copy, asked without reading it. Archive children keep none. */
  async hasStoredContent(id: string): Promise<boolean> {
    const rows = (
      await this.prisma.orm.public.File.where({ id })
        .where((file) => file.content.isNotNull())
        .aggregate((agg) => ({ total: agg.count() }))
    ).total;
    return rows > 0;
  }

  /** The stored base64 copy alone, for when the copy on disk cannot be read. */
  async findStoredContent(id: string): Promise<string | null> {
    const row = await this.prisma.orm.public.File.where({ id }).select('content').first();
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
    const rows = await this.prisma.orm.public.File.where((file) => file.id.in([...ids]))
      .where(placeholderRowWhere())
      .select('id')
      .all();
    return new Set(rows.map((row) => row.id));
  }

  /**
   * One page for the owner's list: never the bytes or the text. A plain text upload is stored whole
   * as both, so one page of large files is hundreds of megabytes.
   */
  async findAll(filters: FileFilters, page: number, limit: number): Promise<OwnerFileView[]> {
    return this.matching(filters)
      .select(...FILE_METADATA_COLUMNS)
      .orderBy((file) => file.createdAt.desc())
      .offset((page - 1) * limit)
      .limit(limit)
      .all();
  }

  async updateIngestionStatus(id: string, status: FileIngestionStatus): Promise<void> {
    requireRow(
      await this.prisma.orm.public.File.where({ id })
        .select('id')
        .updateFirst({ ingestionStatus: status }),
      'File',
    );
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
    requireRow(
      await this.prisma.orm.public.File.where({ id }).select('id').updateFirst({
        extractedText: result.extractedText,
        extractionError: result.extractionError,
        ingestionStatus: result.status,
      }),
      'File',
    );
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
    const count = await this.prisma.orm.public.File.where({
      id,
      ingestionStatus: FileIngestionStatus.COMPLETED,
      extractionError: null,
    })
      .where((file) => file.extractedText.like(`${VIDEO_PLACEHOLDER_PREFIX}%`))
      .updateAndCount({
        extractedText: write.extractedText,
        extractionError: write.extractionError,
        ingestionStatus: write.status,
        extractionMetadata: write.metadata,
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
    return this.prisma.orm.public.File.where({ ingestionStatus: 'PROCESSING' })
      .where((file) => file.updatedAt.lt(cutoff))
      .orderBy((file) => file.updatedAt.asc())
      .limit(limit)
      .all();
  }

  /**
   * Ends one row whose job died outside its own handler. Conditional: a row that already reached
   * COMPLETED or FAILED keeps what it has. Returns whether this call wrote.
   */
  async failIfUnfinished(id: string, reason: string): Promise<boolean> {
    const count = await this.prisma.orm.public.File.where({ id })
      .where((file) =>
        file.ingestionStatus.in([FileIngestionStatus.PENDING, FileIngestionStatus.PROCESSING]),
      )
      .updateAndCount({ extractionError: reason, ingestionStatus: FileIngestionStatus.FAILED });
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
    const stale = await this.prisma.orm.public.File.where({
      ingestionStatus: FileIngestionStatus.PENDING,
    })
      .where((file) => file.createdAt.lt(cutoff))
      .select('id', 'mimeType')
      .orderBy((file) => file.createdAt.asc())
      .limit(limit)
      .all();
    const archiveIds = stale
      .filter((row) => ARCHIVE_MIME_TYPES.includes(row.mimeType))
      .map((row) => row.id);
    const otherIds = stale
      .filter((row) => !ARCHIVE_MIME_TYPES.includes(row.mimeType))
      .map((row) => row.id);
    const failed =
      archiveIds.length === 0
        ? 0
        : await this.prisma.orm.public.File.where({ ingestionStatus: FileIngestionStatus.PENDING })
            .where((file) => file.id.in(archiveIds))
            .updateAndCount({
              extractionError: archiveReason,
              ingestionStatus: FileIngestionStatus.FAILED,
            });
    const completed =
      otherIds.length === 0
        ? 0
        : await this.prisma.orm.public.File.where({ ingestionStatus: FileIngestionStatus.PENDING })
            .where((file) => file.id.in(otherIds))
            .updateAndCount({ ingestionStatus: FileIngestionStatus.COMPLETED });
    return { failed, completed };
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
    return this.prisma.orm.public.File.where({ ingestionStatus: FileIngestionStatus.PENDING })
      .where((file) =>
        and(
          file.mimeType.in([...ARCHIVE_MIME_TYPES]),
          file.createdAt.lt(before),
          file.id.notIn([...skipIds]),
        ),
      )
      .where(this.notExpired())
      .select(...FILE_ROW_COLUMNS)
      .orderBy((file) => file.createdAt.asc())
      .limit(limit)
      .all();
  }

  /**
   * Video rows still awaiting their job (the `isVideoAwaitingProcessing` state)
   * and untouched since `cutoff` — what the stale-video recovery re-queues.
   */
  async findStaleVideoPlaceholders(cutoff: Date, limit: number): Promise<File[]> {
    return this.prisma.orm.public.File.where({
      ingestionStatus: FileIngestionStatus.COMPLETED,
      extractionError: null,
    })
      .where((file) =>
        and(
          file.mimeType.like('video/%'),
          file.extractedText.like(`${VIDEO_PLACEHOLDER_PREFIX}%`),
          file.updatedAt.lt(cutoff),
        ),
      )
      .orderBy((file) => file.updatedAt.asc())
      .limit(limit)
      .all();
  }

  /**
   * Restarts a re-queued placeholder's stale clock, so the next sweep waits a
   * full window before re-queuing it again. Conditional on the row still
   * awaiting its job: a job that just landed is never touched.
   */
  async touchVideoPlaceholder(id: string): Promise<boolean> {
    const count = await this.prisma.orm.public.File.where({
      id,
      ingestionStatus: FileIngestionStatus.COMPLETED,
      extractionError: null,
    })
      .where((file) => file.extractedText.like(`${VIDEO_PLACEHOLDER_PREFIX}%`))
      .updateAndCount({ updatedAt: new Date() });
    return count === 1;
  }

  /** Writes `REMOVAL_REQUESTED_EXPIRY`: no entry can be linked to this row from now on. */
  async markForRemoval(id: string): Promise<void> {
    await this.prisma.orm.public.File.where({ id }).updateAndCount({
      retentionExpiresAt: REMOVAL_REQUESTED_EXPIRY,
    });
  }

  /** Every file extracted from `parentFileId` that belongs to the same owner. */
  async findChildrenForRemoval(parentFileId: string, userId: string): Promise<RemovableFile[]> {
    return this.prisma.orm.public.File.where({ parentFileId, userId })
      .select('id', 'userId', 'filename', 'storagePath', 'sizeBytes', 'retentionExpiresAt')
      .all();
  }

  /** Deletes the row (chunks cascade). False when another removal already did. */
  async deleteIfPresent(id: string): Promise<boolean> {
    const count = await this.prisma.orm.public.File.where({ id }).deleteAndCount();
    return count > 0;
  }

  /** Whether the row exists and is neither expired nor being removed. */
  async isLiveRow(id: string): Promise<boolean> {
    const { total } = await this.prisma.orm.public.File.where({ id })
      .where(this.notExpired())
      .aggregate((agg) => ({ total: agg.count() }));
    return total > 0;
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
    return this.prisma.transaction(async (transaction) => {
      if (await isOwnerDeleted(transaction, data.userId)) {
        return null;
      }
      // The write locks the archive's row until commit.
      const count = await transaction.orm.public.File.where({
        id: parentFileId,
        userId: data.userId,
      })
        .where(this.notExpired())
        .updateAndCount({ updatedAt: new Date() });
      if (count === 0) {
        return null;
      }
      return transaction.orm.public.File.select(...FILE_ROW_COLUMNS).create({
        ...data,
        parentFileId,
        isExtracted: true,
        archivePath,
      });
    }, ACCOUNT_WRITE_TRANSACTION_OPTIONS);
  }

  /** The next owners that have a file, in id order after `afterUserId`, for the orphan-owner sweep. */
  async findOwnerIdsAfter(afterUserId: string, limit: number): Promise<string[]> {
    const rows = await this.prisma.orm.public.File.where((file) => file.userId.gt(afterUserId))
      .select('userId')
      .distinct('userId')
      .orderBy((file) => file.userId.asc())
      .limit(limit)
      .all();
    return rows.map((row) => row.userId);
  }

  /** The next files of one account in id order, for its purge. */
  async findRemovableByUser(
    userId: string,
    afterId: string,
    limit: number,
  ): Promise<RemovableFile[]> {
    return this.prisma.orm.public.File.where({ userId })
      .where((file) => file.id.gt(afterId))
      .select('id', 'userId', 'filename', 'storagePath', 'sizeBytes', 'retentionExpiresAt')
      .orderBy((file) => file.id.asc())
      .limit(limit)
      .all();
  }

  /** Every row of one account, archive entries included. */
  async countByOwner(userId: string): Promise<number> {
    return this.prisma.orm.public.File.where({ userId })
      .aggregate((agg) => ({ total: agg.count() }))
      .then(({ total }) => total);
  }

  private notExpired(): FileCondition {
    return (file) => or(file.retentionExpiresAt.isNull(), file.retentionExpiresAt.gt(new Date()));
  }

  /**
   * The extraction outcome of one row, without its chunks or original bytes.
   * The archive manifest reads this once per child to classify it.
   */
  async findExtractionState(id: string): Promise<ChildExtractionState | null> {
    return this.prisma.orm.public.File.where({ id })
      .select('mimeType', 'extractedText', 'extractionError', 'ingestionStatus')
      .first();
  }

  /** Only the extracted text of one row — what the archive manifest packs. */
  async findExtractedText(id: string): Promise<string | null> {
    const row = await this.prisma.orm.public.File.where({ id }).select('extractedText').first();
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
    requireRow(
      await this.prisma.orm.public.File.where({ id })
        .select('id')
        .updateFirst({ extractionMetadata: metadata }),
      'File',
    );
  }

  async countAll(filters: FileFilters): Promise<number> {
    const { total } = await this.matching(filters).aggregate((agg) => ({ total: agg.count() }));
    return total;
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
    const groups = await this.prisma.orm.public.File.where((file) =>
      file.parentFileId.in([...parentIds]),
    )
      .groupBy('parentFileId')
      .aggregate((agg) => ({ total: agg.count() }));
    for (const group of groups) {
      if (group.parentFileId !== null) {
        counts.set(group.parentFileId, group.total);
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
    return this.prisma.orm.public.File.where({ id }).first();
  }

  /** Who owns a file and whether it is an archive waiting for a password. */
  async findArchiveState(id: string): Promise<ArchiveStateRow | null> {
    return this.prisma.orm.public.File.where({ id })
      .select(
        'userId',
        'filename',
        'mimeType',
        'ingestionStatus',
        'extractionError',
        'extractionMetadata',
        'storagePath',
      )
      .first();
  }

  /** An archive's own row, without its original bytes or chunks. */
  async findArchiveParent(id: string): Promise<ArchiveParentRow | null> {
    return this.prisma.orm.public.File.where({ id })
      .select('id', 'userId', 'filename', 'extractedText', 'extractionError', 'ingestionStatus')
      .first();
  }

  /** The files extracted from one archive, in path order, capped at `limit`. */
  async findArchiveChildren(parentFileId: string, limit: number): Promise<ArchiveChildRow[]> {
    return this.prisma.orm.public.File.where({ parentFileId })
      .select('id', 'archivePath', 'filename', 'sizeBytes', 'mimeType', 'ingestionStatus')
      .orderBy((file) => file.archivePath.asc())
      .limit(limit)
      .all();
  }

  /** The path inside the archive of every file already extracted from it, owner-scoped. */
  async findExtractedChildPaths(parentFileId: string, userId: string): Promise<ArchiveChildPath[]> {
    return this.prisma.orm.public.File.where({ parentFileId, userId })
      .select('id', 'archivePath')
      .orderBy((file) => file.createdAt.asc())
      .all();
  }

  /** Every file extracted from one archive with where its bytes are, in path order, capped. */
  async findArchiveChildFiles(
    parentFileId: string,
    userId: string,
    limit: number,
  ): Promise<ArchiveChildFile[]> {
    return this.prisma.orm.public.File.where({ parentFileId, userId })
      .select('id', 'archivePath', 'filename', 'sizeBytes', 'storagePath')
      .orderBy((file) => file.archivePath.asc())
      .limit(limit)
      .all();
  }

  async countArchiveChildren(parentFileId: string): Promise<number> {
    return this.prisma.orm.public.File.where({ parentFileId })
      .aggregate((agg) => ({ total: agg.count() }))
      .then(({ total }) => total);
  }

  // Slice C foundation 3 — file retention sweeper.
  // Returns files whose retentionExpiresAt is strictly older than the cutoff. The
  // limit keeps each sweep tick bounded (so DB row locks stay short and the cron
  // tick never holds the connection longer than necessary).
  async findExpiredBefore(cutoff: Date, limit: number): Promise<File[]> {
    this.logger.debug(`findExpiredBefore: cutoff=${cutoff.toISOString()} limit=${String(limit)}`);
    return this.prisma.orm.public.File.where((file) =>
      and(file.retentionExpiresAt.isNotNull(), file.retentionExpiresAt.lt(cutoff)),
    )
      .orderBy((file) => file.retentionExpiresAt.asc())
      .limit(limit)
      .all();
  }

  private matching(filters: FileFilters): PrismaService['orm']['public']['File'] {
    const { ingestionStatus, now, search } = filters;
    // Top-level rows unless a parent is named: an archive's children are listed
    // under it, not on the page beside it, where 500 of them would fill every
    // page of the list.
    // Library files only: an image mask is part of one edit, not a file the owner
    // keeps. Reads by id (download, content, delete) do not filter on this.
    // The status filter is the one the OWNER sees, not the stored column: a
    // placeholder audio / video row stored COMPLETED is listed under PROCESSING
    // (or FAILED) exactly as the response shows it (rule 42 items 10 + 12).
    return this.prisma.orm.public.File.where({
      userId: filters.userId,
      parentFileId: filters.parentFileId ?? null,
      purpose: FilePurpose.LIBRARY,
    })
      .with(
        (query) =>
          ingestionStatus !== undefined &&
          query.where(effectiveIngestionStatusWhere(ingestionStatus, now)),
      )
      .with(
        (query) =>
          search !== undefined &&
          search !== '' &&
          query.where((file) => file.filename.ilike(containsPattern(search))),
      );
  }
}
