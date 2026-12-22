import { Injectable, Logger } from '@nestjs/common';
import {
  ArchiveOperationAction,
  ArchiveOutputFormat,
  ArchiveOutputProtection,
  ArchiveResultCode,
} from '@claw/shared-types';
import { CachedSettingsReader } from '@claw/shared-settings';
import { type File, FileIngestionStatus } from '../../../generated/prisma';
import { BusinessException, EntityNotFoundException } from '../../../common/errors';
import {
  isArchiveMimeType,
  readArchiveFormat,
} from '../../../common/utilities/archive-format.utility';
import {
  isArchiveLocked,
  isArchivePasswordRight,
} from '../../../common/utilities/archive-password.utility';
import { archiveUnlockQueue } from '../../../common/utilities/archive-unlock-queue.utility';
import { ClamavClient } from '../../../infrastructure/clamav/clamav.client';
import { fileSettingsRegistry } from '../../tunable-settings/settings/file.settings';
import { ArchiveRepackManager } from '../managers/archive-repack.manager';
import { ZipExpansionManager } from '../managers/zip-expansion.manager';
import { FilesRepository } from '../repositories/files.repository';
import {
  ARCHIVE_DEFAULT_OUTPUT_KIND,
  ARCHIVE_OUTPUT_KINDS,
} from '../constants/archive-operation.constants';
import { BYTES_PER_MEGABYTE } from '../constants/zip-expansion.constants';
import {
  emptyArchiveResult,
  isLockedReason,
  isUsablePassword,
  needsOpening,
  outputPasswordOf,
  refusedArchiveResult,
  requestProblem,
} from '../utilities/archive-operation.utility';
import { archiveOutputName } from '../utilities/archive-output-name.utility';
import type {
  ArchiveChildFile,
  ArchiveOperationRequest,
  ArchiveOperationResult,
  ArchiveOutputFile,
  ArchiveSkippedSummary,
  ArchiveState,
} from '../types/archive-operation.types';
import type { ArchiveFormat } from '../../../common/enums/archive-format.enum';
import type { ArchiveExtractionMetadata } from '../types/zip-expansion.types';
import { ArchiveEntriesService } from './archive-entries.service';
import { FilesService } from './files.service';

const PENDING_STATUSES: ReadonlySet<FileIngestionStatus> = new Set([
  FileIngestionStatus.PENDING,
  FileIngestionStatus.PROCESSING,
]);

/**
 * What chat asks of an uploaded archive (ADR-312): open it with a password from the user's own
 * messages, hand its files back, or pack them into a new ZIP or 7z that may be protected.
 *
 * Every answer is a code, never a sentence about what might have happened: a file is reported only
 * once it is stored. Passwords are arguments of the engine; nothing here logs, stores or returns one.
 */
@Injectable()
export class ArchiveOperationService {
  private readonly logger = new Logger(ArchiveOperationService.name);

  constructor(
    private readonly filesRepository: FilesRepository,
    private readonly filesService: FilesService,
    private readonly archiveEntriesService: ArchiveEntriesService,
    private readonly zipExpansionManager: ZipExpansionManager,
    private readonly repackManager: ArchiveRepackManager,
    private readonly clamav: ClamavClient,
    private readonly settings: CachedSettingsReader,
  ) {}

  async getState(fileId: string, userId: string): Promise<ArchiveState> {
    const row = await this.filesRepository.findArchiveState(fileId);
    if (row?.userId !== userId) {
      throw new EntityNotFoundException('File', fileId);
    }
    return {
      isArchive: isArchiveMimeType(row.mimeType),
      filename: row.filename,
      ingestionStatus: row.ingestionStatus,
      locked: isLockedReason(row.extractionError),
    };
  }

  async run(request: ArchiveOperationRequest): Promise<ArchiveOperationResult> {
    return archiveUnlockQueue.run(`${request.userId}:${request.fileId}`, () =>
      this.perform(request),
    );
  }

  private async perform(request: ArchiveOperationRequest): Promise<ArchiveOperationResult> {
    const file = await this.findOwned(request);
    const result = emptyArchiveResult(file.filename);
    this.logger.log(
      `perform: file=${file.id} action=${request.action} protection=${request.protection} candidates=${String(request.passwords.length)}`,
    );
    if (!isArchiveMimeType(file.mimeType)) {
      return { ...result, code: ArchiveResultCode.REFUSED, reasonCode: 'NOT_AN_ARCHIVE' };
    }
    if (PENDING_STATUSES.has(file.ingestionStatus)) {
      return { ...result, code: ArchiveResultCode.STILL_PROCESSING };
    }
    const problem = requestProblem(request);
    if (problem !== null) {
      return { ...result, code: problem };
    }
    const opened = await this.open(file, request, result);
    return opened.code === ArchiveResultCode.UNLOCKED
      ? this.deliver(file, request, opened)
      : opened;
  }

  private async findOwned(request: ArchiveOperationRequest): Promise<File> {
    const file = await this.filesRepository.findForUnlockRetry(request.fileId);
    // Someone else's file is "not found", not "forbidden": a 403 would confirm the id exists.
    if (file?.userId !== request.userId) {
      throw new EntityNotFoundException('File', request.fileId);
    }
    return file;
  }

  // Ends at UNLOCKED (the files are readable) or at the code that says why they are not.
  private async open(
    file: File,
    request: ArchiveOperationRequest,
    result: ArchiveOperationResult,
  ): Promise<ArchiveOperationResult> {
    const format = readArchiveFormat(file.storagePath);
    if (format === null) {
      return { ...result, code: ArchiveResultCode.REFUSED, reasonCode: 'UNSUPPORTED_FORMAT' };
    }
    const maxEntryCount = this.settings.get(fileSettingsRegistry.settings.archiveMaxEntryCount);
    const lockRequest = { archivePath: file.storagePath, format, maxEntryCount };
    const sourceLocked = await isArchiveLocked(lockRequest);
    const index = sourceLocked ? await this.findPassword(file, format, request.passwords) : null;
    const known = { ...result, sourceLocked, sourcePasswordIndex: index };

    if (needsOpening(file)) {
      if (sourceLocked && index === null) {
        return {
          ...known,
          code:
            request.passwords.length === 0
              ? ArchiveResultCode.PASSWORD_REQUIRED
              : ArchiveResultCode.WRONG_PASSWORD,
        };
      }
      // Fail closed before spending an extraction: with no scanner every entry would be refused.
      if ((await this.clamav.ping()) === false) {
        return { ...known, code: ArchiveResultCode.SCANNER_UNAVAILABLE };
      }
      return this.expand(file, index === null ? undefined : request.passwords.at(index), known);
    }
    return refusedArchiveResult(file) ?? { ...known, code: ArchiveResultCode.UNLOCKED };
  }

  private async findPassword(
    file: File,
    format: ArchiveFormat,
    passwords: readonly string[],
  ): Promise<number | null> {
    const { settings } = fileSettingsRegistry;
    const lockRequest = {
      archivePath: file.storagePath,
      format,
      maxEntryCount: this.settings.get(settings.archiveMaxEntryCount),
    };
    const limit = Math.min(
      passwords.length,
      this.settings.get(settings.archiveMaxPasswordCandidates),
    );
    for (let index = 0; index < limit; index += 1) {
      const password = passwords.at(index);
      if (password !== undefined && (await isArchivePasswordRight(lockRequest, password))) {
        return index;
      }
    }
    return null;
  }

  private async expand(
    file: File,
    password: string | undefined,
    known: ArchiveOperationResult,
  ): Promise<ArchiveOperationResult> {
    try {
      // With a password: one attempt, so files an earlier run made are reused, not made twice.
      await this.zipExpansionManager.expandArchive(
        file,
        undefined,
        password,
        password === undefined ? 0 : 1,
      );
    } catch (error: unknown) {
      if (!(error instanceof BusinessException)) {
        throw error;
      }
      return { ...known, code: ArchiveResultCode.FAILED, reasonCode: error.code };
    }
    const after = await this.filesRepository.findForUnlockRetry(file.id);
    return after === null
      ? { ...known, code: ArchiveResultCode.FAILED, reasonCode: 'REMOVED' }
      : (refusedArchiveResult(after) ?? { ...known, code: ArchiveResultCode.UNLOCKED });
  }

  private async deliver(
    file: File,
    request: ArchiveOperationRequest,
    opened: ArchiveOperationResult,
  ): Promise<ArchiveOperationResult> {
    const { settings } = fileSettingsRegistry;
    const maxEntries = this.settings.get(settings.archiveRepackMaxEntries);
    const files = await this.filesRepository.findArchiveChildFiles(
      file.id,
      file.userId,
      maxEntries + 1,
    );
    const result = { ...opened, ...(await this.skippedOf(file)), fileCount: files.length };
    if (files.length === 0) {
      return { ...result, code: ArchiveResultCode.NOTHING_TO_PACK };
    }
    if (request.action === ArchiveOperationAction.UNLOCK) {
      return result;
    }
    if (files.length > maxEntries) {
      return { ...result, code: ArchiveResultCode.TOO_MANY_FILES };
    }
    const totalBytes = files.reduce((sum, child) => sum + child.sizeBytes, 0);
    if (totalBytes > this.settings.get(settings.archiveRepackMaxTotalMb) * BYTES_PER_MEGABYTE) {
      return { ...result, code: ArchiveResultCode.TOO_LARGE };
    }
    if (
      request.protection === ArchiveOutputProtection.SOURCE &&
      opened.sourcePasswordIndex === null
    ) {
      return {
        ...result,
        code: opened.sourceLocked
          ? ArchiveResultCode.PASSWORD_REQUIRED
          : ArchiveResultCode.NEW_PASSWORD_NEEDED,
      };
    }
    return this.produce(file, request, result, files);
  }

  private async produce(
    file: File,
    request: ArchiveOperationRequest,
    result: ArchiveOperationResult,
    files: ArchiveChildFile[],
  ): Promise<ArchiveOperationResult> {
    const password = outputPasswordOf(request, result.sourcePasswordIndex);
    if (password !== undefined && !isUsablePassword(password, request.format)) {
      return { ...result, code: ArchiveResultCode.NEW_PASSWORD_UNSUPPORTED };
    }
    const only = files.length === 1 ? files[0] : undefined;
    // One plain file asked for as itself is handed back as itself.
    const asItself =
      request.action === ArchiveOperationAction.EXTRACT &&
      password === undefined &&
      request.format === undefined;
    const output =
      asItself && only
        ? {
            fileId: only.id,
            filename: only.filename,
            sizeBytes: only.sizeBytes,
            encrypted: false,
            weakEncryption: false,
          }
        : await this.pack(file, request, files, password);
    return { ...result, code: ArchiveResultCode.DELIVERED, output };
  }

  private async pack(
    file: File,
    request: ArchiveOperationRequest,
    files: ArchiveChildFile[],
    password: string | undefined,
  ): Promise<ArchiveOutputFile> {
    const kind =
      ARCHIVE_OUTPUT_KINDS.get(request.format ?? ArchiveOutputFormat.ZIP) ??
      ARCHIVE_DEFAULT_OUTPUT_KIND;
    const encrypted = password !== undefined;
    const zipCrypto =
      encrypted &&
      request.windowsCompatible === true &&
      request.format !== ArchiveOutputFormat.SEVEN_ZIP;
    return this.repackManager.withPackedArchive(
      files,
      { kind, password, zipCrypto },
      async (packed) => {
        const stored = await this.filesService.storeArchiveOutput({
          userId: file.userId,
          filename: archiveOutputName(file.filename, encrypted, kind.extension),
          mimeType: kind.mimeType,
          stagedPath: packed.stagedPath,
          sizeBytes: packed.sizeBytes,
        });
        return { ...stored, sizeBytes: packed.sizeBytes, encrypted, weakEncryption: zipCrypto };
      },
    );
  }

  private async skippedOf(file: File): Promise<ArchiveSkippedSummary> {
    const listing = await this.archiveEntriesService.getArchiveEntries(file.id, file.userId);
    const skipped = listing.entries
      .filter((entry) => entry.childFileId === null)
      .map((entry) => ({ path: entry.archivePath, status: entry.status }));
    const row = await this.filesRepository.findForUnlockRetry(file.id);
    const metadata = row?.extractionMetadata as ArchiveExtractionMetadata | null | undefined;
    return {
      skipped: skipped.slice(
        0,
        this.settings.get(fileSettingsRegistry.settings.archiveReplySkippedMaxNames),
      ),
      skippedCount: Math.max(skipped.length, metadata?.skippedEntryCount ?? 0),
    };
  }
}
