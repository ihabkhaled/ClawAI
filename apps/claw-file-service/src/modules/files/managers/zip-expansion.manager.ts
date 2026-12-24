import { randomUUID } from 'node:crypto';
import * as path from 'node:path';
import { forwardRef, HttpStatus, Inject, Injectable, Logger } from '@nestjs/common';
import { RabbitMQService } from '@claw/shared-rabbitmq';
import { CachedSettingsReader } from '@claw/shared-settings';
import {
  EventPattern,
  type FileArchiveExpandedPayload,
  type FileFailedPayload,
} from '@claw/shared-types';
import { FileIngestionStatus } from '../../../generated/prisma';
import { AppConfig } from '../../../app/config/app.config';
import { BusinessException } from '../../../common/errors/business.exception';
import { archiveExpansionSlots } from '../../../common/utilities/whole-file-memory-budget.utility';
import { ArchiveEntryStatus } from '../../../common/enums/archive-entry-status.enum';
import {
  deleteFile,
  readStagedEntry,
  saveFile,
} from '../../../common/utilities/file-storage.utility';
import {
  prepareExtractionDir,
  removeExtractionDir,
} from '../../../common/utilities/zip-extraction.utility';
import { validateAndExtractArchive } from '../../../common/utilities/archive-extraction.utility';
import {
  isArchiveMimeType,
  resolveUploadMimeType,
} from '../../../common/utilities/archive-format.utility';
import {
  ARCHIVE_ENCRYPTED_ERROR_CODE,
  ARCHIVE_REMOVED_MESSAGE,
  ARCHIVE_ROOT_DEPTH,
  ARCHIVE_STAGING_FAILED_ERROR_CODE,
  ARCHIVE_STAGING_FAILED_MESSAGE,
  ARCHIVE_WRONG_PASSWORD_ERROR_CODE,
  ARCHIVE_WRONG_PASSWORD_MESSAGE,
  BYTES_PER_MEGABYTE,
  ZIP_EXPANSION_FAILED_ERROR_CODE,
} from '../constants/zip-expansion.constants';
import { fileSettingsRegistry } from '../../tunable-settings/settings/file.settings';
import { FilesRepository } from '../repositories/files.repository';
import { FileChunksRepository } from '../repositories/file-chunks.repository';
import {
  buildArchiveManifest,
  classifyExtractedChild,
  toSkippedRow,
} from '../utilities/archive-manifest.utility';
import { FileProcessingManager } from './file-processing.manager';
import { FileSecurityManager } from './file-security.manager';
import type { ArchiveManifestRow } from '../types/archive-manifest.types';
import type {
  ArchiveExtractionMetadata,
  ExtractedEntry,
  FileProcessingContract,
  ZipExtractionContext,
  ZipExtractionResult,
  ZipExtractionThresholds,
} from '../types/zip-expansion.types';
import { type FileRow } from '../types/files.types';
import { provenanceToKeep } from '../utilities/file-provenance.utility';

@Injectable()
export class ZipExpansionManager {
  private readonly logger = new Logger(ZipExpansionManager.name);

  constructor(
    private readonly fileSecurityManager: FileSecurityManager,
    private readonly filesRepository: FilesRepository,
    private readonly fileChunksRepository: FileChunksRepository,
    // Typed as the contract, NOT as FileProcessingManager: a class-typed
    // parameter makes tsgo emit the class into `design:paramtypes`, which is
    // read while this module is still evaluating and throws
    // `Cannot access 'FileProcessingManager' before initialization` under ESM.
    // The forwardRef closure below is lazy and stays as it is.
    @Inject(forwardRef(() => FileProcessingManager))
    private readonly fileProcessingManager: FileProcessingContract,
    private readonly rabbitMQService: RabbitMQService,
    private readonly settings: CachedSettingsReader,
  ) {}

  /**
   * Expands an archive into child file rows and writes the archive manifest to
   * the archive's own `extractedText`.
   *
   * `context` is omitted for an uploaded archive and passed when this manager
   * recurses into an archive inside an archive: it carries the nesting depth and
   * the extracted-bytes budget every level shares.
   *
   * `password` and `passwordAttempts` are batch A3 (the in-chat password
   * prompt): `ArchiveEntriesService.submitPassword` is the only caller that
   * passes them, after it has already checked the retry cap. They reach the
   * 7-Zip engine as an argument only (`ArchiveExtractionOptions.password`) —
   * never logged, stored beyond `passwordAttempts` itself, or put in an event.
   */
  async expandArchive(
    parentFile: FileRow,
    context?: ZipExtractionContext,
    password?: string,
    passwordAttempts = 0,
  ): Promise<void> {
    if (context !== undefined) {
      // An archive inside an archive runs in its parent's turn: waiting for a second one would
      // wait for itself.
      await this.expandNow(parentFile, context, password, passwordAttempts);
      return;
    }
    // The extraction directory is tmpfs, which is memory, so uploaded archives take turns. The
    // row stays PENDING ("not yet") while it waits.
    if (archiveExpansionSlots.wouldWait(1)) {
      this.logger.log(
        `expandArchive: parentFileId=${parentFile.id} waits for its turn, ${String(archiveExpansionSlots.queued)} already queued`,
      );
    }
    await archiveExpansionSlots.run(1, () =>
      this.expandNow(parentFile, this.createRootContext(), password, passwordAttempts),
    );
  }

  private async expandNow(
    parentFile: FileRow,
    expansion: ZipExtractionContext,
    password: string | undefined,
    passwordAttempts: number,
  ): Promise<void> {
    this.logger.log(
      `expandArchive: starting parentFileId=${parentFile.id} depth=${String(expansion.depth)}`,
    );
    // Re-extraction safety: if the parent archive is being reprocessed, drop
    // any stale chunks left over from a previous attempt so the audit trail
    // and chunk count reflect THIS expansion run, not a partial earlier one.
    await this.fileChunksRepository.deleteByFileId(parentFile.id);

    await this.fileProcessingManager.updateIngestionStatus(
      parentFile.id,
      FileIngestionStatus.PROCESSING,
    );

    let destDir: string;
    try {
      destDir = prepareExtractionDir(AppConfig.get().ZIP_TEMP_EXTRACTION_PATH, parentFile.id);
    } catch (error: unknown) {
      // The real cause names a server path, so it is logged and not stored.
      this.logger.error(
        `expandArchive: parentFileId=${parentFile.id} no extraction directory — ${error instanceof Error ? error.message : 'unknown'}`,
      );
      await this.handleStagingFailure(parentFile, passwordAttempts);
      return;
    }
    try {
      await this.expandInto(parentFile, destDir, expansion, password, passwordAttempts);
    } finally {
      // The temp directory is tmpfs and only a staging area: every child has
      // been copied to FILE_STORAGE_PATH by now, or the expansion failed.
      removeExtractionDir(destDir);
    }
  }

  // The row is already PROCESSING: it must end FAILED here, or nothing ends it before the daily sweep
  // (production 2026-12-03, EACCES on the staging tmpfs).
  private async handleStagingFailure(parentFile: FileRow, passwordAttempts: number): Promise<void> {
    if (passwordAttempts === 0) {
      await this.handleExtractionFailure(parentFile, new Error(ARCHIVE_STAGING_FAILED_MESSAGE));
      return;
    }
    await this.refuseUncheckedRetry(parentFile);
  }

  // A password retry the server could not carry out (no staging, full disk, a damaged archive): no
  // attempt is spent, and the caller gets its own code, never one that reads as "wrong password".
  private async refuseUncheckedRetry(parentFile: FileRow): Promise<never> {
    await this.restoreRow(parentFile);
    throw new BusinessException(
      ARCHIVE_STAGING_FAILED_MESSAGE,
      ARCHIVE_STAGING_FAILED_ERROR_CODE,
      HttpStatus.SERVICE_UNAVAILABLE,
    );
  }

  private async refuseWrongPassword(parentFile: FileRow, passwordAttempts: number): Promise<void> {
    await this.recordFailedPasswordAttempt(parentFile, passwordAttempts);
    await this.restoreRow(parentFile);
    // A wholly encrypted archive is still FAILED with ARCHIVE_ENCRYPTED, which already says it.
    if (parentFile.ingestionStatus !== FileIngestionStatus.FAILED) {
      throw new BusinessException(
        ARCHIVE_WRONG_PASSWORD_MESSAGE,
        ARCHIVE_WRONG_PASSWORD_ERROR_CODE,
        HttpStatus.BAD_REQUEST,
      );
    }
  }

  // The row goes back exactly as it was before the retry: its manifest, its readable files and the
  // ARCHIVE_ENCRYPTED reason that lets the next password in.
  private async restoreRow(parentFile: FileRow): Promise<void> {
    await this.filesRepository.saveExtractionResult(parentFile.id, {
      extractedText: parentFile.extractedText,
      extractionError: parentFile.extractionError,
      status: parentFile.ingestionStatus,
    });
    if (parentFile.ingestionStatus === FileIngestionStatus.FAILED) {
      this.publishFailure(parentFile, parentFile.extractionError ?? ARCHIVE_STAGING_FAILED_MESSAGE);
    }
  }

  private createRootContext(): ZipExtractionContext {
    return {
      depth: ARCHIVE_ROOT_DEPTH,
      budget: {
        remainingBytes:
          this.settings.get(fileSettingsRegistry.settings.archiveMaxExtractedSizeMb) *
          BYTES_PER_MEGABYTE,
      },
    };
  }

  private async expandInto(
    parentFile: FileRow,
    destDir: string,
    context: ZipExtractionContext,
    password?: string,
    passwordAttempts = 0,
  ): Promise<void> {
    let extraction: ZipExtractionResult;
    try {
      extraction = await validateAndExtractArchive(
        parentFile.storagePath,
        destDir,
        this.readThresholds(),
        context,
        { archiveFilename: parentFile.filename, password },
      );
    } catch (error: unknown) {
      await this.handleExtractionFailure(parentFile, error, passwordAttempts);
      return;
    }

    try {
      const existing = await this.findAlreadyExtracted(parentFile, passwordAttempts);
      const rows = await this.onboardExtractedEntries(
        parentFile,
        extraction.entries,
        context,
        existing,
      );
      await this.finalize(parentFile, rows, extraction, context, passwordAttempts);
    } catch (error: unknown) {
      await this.handleExtractionFailure(parentFile, error, passwordAttempts);
    }
  }

  private readThresholds(): ZipExtractionThresholds {
    const { settings } = fileSettingsRegistry;
    return {
      maxExtractedSizeMb: this.settings.get(settings.archiveMaxExtractedSizeMb),
      maxEntryCount: this.settings.get(settings.archiveMaxEntryCount),
      maxNestingDepth: this.settings.get(settings.archiveMaxNestingDepth),
      compressionRatioThreshold: this.settings.get(settings.archiveCompressionRatioThreshold),
    };
  }

  /**
   * What an earlier run of this archive already made into files, as `archivePath -> ids`. Only a
   * password retry runs an archive twice: the entries of a partly encrypted one are already there.
   * Read inside the expansion's turn, so two retries cannot both miss them.
   */
  private async findAlreadyExtracted(
    parentFile: FileRow,
    passwordAttempts: number,
  ): Promise<Map<string, string[]>> {
    const byPath = new Map<string, string[]>();
    if (passwordAttempts === 0) {
      return byPath;
    }
    const children = await this.filesRepository.findExtractedChildPaths(
      parentFile.id,
      parentFile.userId,
    );
    for (const child of children) {
      if (child.archivePath !== null) {
        byPath.set(child.archivePath, [...(byPath.get(child.archivePath) ?? []), child.id]);
      }
    }
    return byPath;
  }

  private async onboardExtractedEntries(
    parentFile: FileRow,
    entries: ReadonlyArray<ExtractedEntry>,
    context: ZipExtractionContext,
    existing: Map<string, string[]>,
  ): Promise<ArchiveManifestRow[]> {
    const rows: ArchiveManifestRow[] = [];
    for (const entry of entries) {
      // Keeps its id: a message may already attach it. Each existing file answers for one entry.
      const childId = existing.get(entry.archivePath)?.shift();
      rows.push(
        childId === undefined
          ? await this.onboardSingleEntry(parentFile, entry, context)
          : await this.describeChild(childId, entry),
      );
    }
    return rows;
  }

  private async describeChild(
    childFileId: string,
    entry: ExtractedEntry,
  ): Promise<ArchiveManifestRow> {
    const state = await this.filesRepository.findExtractionState(childFileId);
    return classifyExtractedChild({
      archivePath: entry.archivePath,
      sizeBytes: entry.sizeBytes,
      childFileId,
      state,
    });
  }

  private async onboardSingleEntry(
    parentFile: FileRow,
    entry: ExtractedEntry,
    context: ZipExtractionContext,
  ): Promise<ArchiveManifestRow> {
    const filename = path.basename(entry.archivePath);
    const buffer = readStagedEntry(entry.path);
    // An entry's MIME comes from its extension; an archive named without one
    // ("backup", "data.bin") is recognised by its bytes, as an upload is.
    const mimeType = await resolveUploadMimeType(entry.mimeType, buffer);
    if (isArchiveMimeType(mimeType) && context.depth >= this.readThresholds().maxNestingDepth) {
      return toSkippedRow({
        archivePath: entry.archivePath,
        sizeBytes: entry.sizeBytes,
        status: ArchiveEntryStatus.SKIPPED_NESTING_DEPTH,
      });
    }
    const check = await this.fileSecurityManager.runAllChecks(filename, mimeType, buffer);
    if (!check.passed) {
      this.logger.warn(`onboardSingleEntry: SKIPPED unsafe entry parentId=${parentFile.id}`);
      return toSkippedRow({
        archivePath: entry.archivePath,
        sizeBytes: entry.sizeBytes,
        status: ArchiveEntryStatus.SKIPPED_UNSAFE,
      });
    }

    // Persistent storage, exactly like a direct upload. The extraction dir is a
    // tmpfs staging area removed after this expansion; a child pointing into it
    // lost its bytes on the next restart. The UUID keeps two entries with the
    // same basename (src/index.ts, test/index.ts) from overwriting each other.
    const storagePath = saveFile(`${String(Date.now())}-${randomUUID()}-${filename}`, buffer);
    const child = await this.filesRepository.createExtractedChild(
      {
        userId: parentFile.userId,
        filename,
        mimeType,
        sizeBytes: entry.sizeBytes,
        storagePath,
        // A child lives exactly as long as the archive it came from.
        retentionExpiresAt: parentFile.retentionExpiresAt,
        provenance: provenanceToKeep(parentFile.provenance),
      },
      parentFile.id,
      entry.archivePath,
    );
    if (child === null) {
      // The archive was deleted while it was being expanded: keep no bytes and stop.
      deleteFile(storagePath);
      throw new Error(ARCHIVE_REMOVED_MESSAGE);
    }

    await this.processChild(child, context);

    return this.describeChild(child.id, entry);
  }

  // A nested archive — any supported format inside any other — recurses HERE,
  // not through FileProcessingManager: that route starts a fresh root context,
  // which is how depth used to reset at every level and the depth limit
  // was never enforced. The extractor skipped a nested archive at the depth
  // limit by its extension, and onboardSingleEntry by its bytes, so one that
  // reaches this point may be opened.
  private async processChild(child: FileRow, context: ZipExtractionContext): Promise<void> {
    if (isArchiveMimeType(child.mimeType)) {
      await this.expandArchive(child, { depth: context.depth + 1, budget: context.budget });
      return;
    }
    await this.fileProcessingManager.processFile(child);
  }

  private async finalize(
    parentFile: FileRow,
    childRows: ReadonlyArray<ArchiveManifestRow>,
    extraction: ZipExtractionResult,
    context: ZipExtractionContext,
    passwordAttempts = 0,
  ): Promise<void> {
    const childFileCount = childRows.filter((row) => row.childFileId !== null).length;
    const manifest = await buildArchiveManifest({
      archiveFilename: parentFile.filename,
      rows: [...childRows, ...extraction.skippedEntries.map((entry) => toSkippedRow(entry))],
      fileEntryCount: extraction.fileEntryCount,
      encryptedEntryCount: extraction.encryptedEntryCount,
      totalExtractedBytes: extraction.totalExtractedBytes,
      loadText: (childFileId) => this.filesRepository.findExtractedText(childFileId),
    });

    await this.filesRepository.recordExtractionMetadata(parentFile.id, {
      childFileCount,
      totalExtractedBytes: extraction.totalExtractedBytes,
      expandedAt: new Date().toISOString(),
      fileEntryCount: extraction.fileEntryCount,
      skippedEntryCount: extraction.fileEntryCount - childFileCount,
      encryptedEntryCount: extraction.encryptedEntryCount,
      depth: context.depth,
      passwordAttempts,
    });

    const allEncrypted =
      extraction.encryptedEntryCount > 0 &&
      extraction.encryptedEntryCount === extraction.fileEntryCount;
    if (allEncrypted) {
      await this.finalizeAllEncrypted(parentFile, manifest, extraction.encryptedEntryCount);
      return;
    }

    await this.filesRepository.saveExtractionResult(parentFile.id, {
      extractedText: manifest,
      extractionError:
        extraction.encryptedEntryCount > 0
          ? `${ARCHIVE_ENCRYPTED_ERROR_CODE}: ${String(extraction.encryptedEntryCount)} of ${String(extraction.fileEntryCount)} files are password-protected and were skipped`
          : null,
      status: FileIngestionStatus.COMPLETED,
    });

    const payload: FileArchiveExpandedPayload = {
      parentFileId: parentFile.id,
      userId: parentFile.userId,
      parentFilename: parentFile.filename,
      childFileCount,
      totalExtractedBytes: extraction.totalExtractedBytes,
      timestamp: new Date().toISOString(),
    };
    void this.rabbitMQService.publish(EventPattern.FILE_ARCHIVE_EXPANDED, payload);
    this.logger.log(
      `expandArchive: completed parentFileId=${parentFile.id} children=${String(childFileCount)} bytes=${String(extraction.totalExtractedBytes)} manifestChars=${String(manifest.length)}`,
    );
  }

  // Nothing in the archive could be read. The row is FAILED — it is not usable —
  // but it still carries the manifest, so a model attached to it says "this
  // archive is encrypted" instead of "this file could not be parsed".
  private async finalizeAllEncrypted(
    parentFile: FileRow,
    manifest: string,
    encryptedCount: number,
  ): Promise<void> {
    const errorMessage = `${ARCHIVE_ENCRYPTED_ERROR_CODE}: all ${String(encryptedCount)} files are password-protected`;
    this.logger.warn(`expandArchive: parentFileId=${parentFile.id} ${errorMessage}`);
    await this.filesRepository.saveExtractionResult(parentFile.id, {
      extractedText: manifest,
      extractionError: errorMessage,
      status: FileIngestionStatus.FAILED,
    });
    this.publishFailure(parentFile, errorMessage);
  }

  private async handleExtractionFailure(
    parentFile: FileRow,
    error: unknown,
    passwordAttempts = 0,
  ): Promise<void> {
    const errorMessage = error instanceof Error ? error.message : 'Unknown ZIP expansion error';
    const code = error instanceof BusinessException ? error.code : ZIP_EXPANSION_FAILED_ERROR_CODE;
    // A deleted archive has no row to mark and nobody to tell.
    if (!(await this.filesRepository.isLiveRow(parentFile.id))) {
      this.logger.log(
        `expandArchive: parentFileId=${parentFile.id} was removed, expansion stopped`,
      );
      return;
    }
    this.logger.error(
      `expandArchive: parentFileId=${parentFile.id} failed code=${code} message=${errorMessage}`,
    );

    if (passwordAttempts > 0 && code === ARCHIVE_ENCRYPTED_ERROR_CODE) {
      await this.refuseWrongPassword(parentFile, passwordAttempts);
      return;
    }
    // Anything but a verdict on the archive's contents leaves it as it was.
    if (passwordAttempts > 0 && code === ZIP_EXPANSION_FAILED_ERROR_CODE) {
      await this.refuseUncheckedRetry(parentFile);
    }
    // A refusal of what the password unlocked (a bomb, a traversal) ends the archive, and counts.
    if (passwordAttempts > 0) {
      await this.recordFailedPasswordAttempt(parentFile, passwordAttempts);
    }

    // The reason is stored with the status, as for any other file, so a model
    // attached to a rejected archive can tell the user why.
    await this.filesRepository.saveExtractionResult(parentFile.id, {
      extractedText: null,
      extractionError: `${code}: ${errorMessage}`,
      status: FileIngestionStatus.FAILED,
    });
    this.publishFailure(parentFile, `${code}: ${errorMessage}`);
  }

  // This throw happened before `finalize` ran, so nothing else has written
  // extractionMetadata for this attempt yet — carry forward whatever the
  // PREVIOUS attempt recorded (child counts etc. are stale but harmless; they
  // describe an archive that never delivered anything either way).
  private async recordFailedPasswordAttempt(
    parentFile: FileRow,
    passwordAttempts: number,
  ): Promise<void> {
    const previous = parentFile.extractionMetadata as ArchiveExtractionMetadata | null;
    await this.filesRepository.recordExtractionMetadata(parentFile.id, {
      childFileCount: previous?.childFileCount ?? 0,
      totalExtractedBytes: previous?.totalExtractedBytes ?? 0,
      expandedAt: new Date().toISOString(),
      fileEntryCount: previous?.fileEntryCount ?? 0,
      skippedEntryCount: previous?.skippedEntryCount ?? 0,
      encryptedEntryCount: previous?.encryptedEntryCount ?? 0,
      depth: previous?.depth ?? ARCHIVE_ROOT_DEPTH,
      passwordAttempts,
    });
  }

  private publishFailure(parentFile: FileRow, errorMessage: string): void {
    const payload: FileFailedPayload = {
      fileId: parentFile.id,
      userId: parentFile.userId,
      filename: parentFile.filename,
      errorMessage,
      failureStage: 'EXTRACTION',
      timestamp: new Date().toISOString(),
    };
    void this.rabbitMQService.publish(EventPattern.FILE_FAILED, payload);
  }
}
