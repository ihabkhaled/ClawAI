import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  ArchiveOperationAction,
  ArchiveOutputFormat,
  ArchiveOutputProtection,
  ArchiveResultCode,
  Permission,
} from '@claw/shared-types';
import { CachedSettingsReader } from '@claw/shared-settings';
import { ENTITLEMENTS_ADAPTER, type EntitlementsAdapter } from '@claw/shared-entitlements';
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
import { ArchiveBarReason } from '../../../common/enums/archive-bar-reason.enum';
import { FileSlotMiss } from '../../../common/enums/file-slot-miss.enum';
import { archiveOutputSchema } from '../dto/file-slot.dto';
import { ArchiveRepackManager } from '../managers/archive-repack.manager';
import { FileSlotManager } from '../managers/file-slot.manager';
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
  listed,
  namedFile,
  needsOpening,
  outputPasswordOf,
  refusedArchiveResult,
  requestProblem,
} from '../utilities/archive-operation.utility';
import { archiveOutputName } from '../utilities/archive-output-name.utility';
import { provenanceToKeep } from '../utilities/file-provenance.utility';
import type {
  ArchiveChildFile,
  ArchiveOperationRequest,
  ArchiveOperationResult,
  ArchiveOutputFile,
  ArchiveSkippedSummary,
  ArchiveState,
  ArchiveStateRow,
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
    private readonly slots: FileSlotManager,
    @Inject(ENTITLEMENTS_ADAPTER) private readonly entitlements: EntitlementsAdapter,
  ) {}

  async getState(fileId: string, userId: string): Promise<ArchiveState> {
    const row = await this.filesRepository.findArchiveState(fileId);
    if (row?.userId !== userId) {
      throw new EntityNotFoundException('File', fileId);
    }
    const isArchive = isArchiveMimeType(row.mimeType);
    return {
      isArchive,
      filename: row.filename,
      ingestionStatus: row.ingestionStatus,
      locked: isLockedReason(row.extractionError) || (isArchive && (await this.isOwnLocked(row))),
    };
  }

  /** An archive the service packed itself was never opened, so no stored reason says it is locked. */
  private async isOwnLocked(row: ArchiveStateRow): Promise<boolean> {
    const { ingestionStatus, extractionMetadata, storagePath: archivePath } = row;
    if (ingestionStatus !== FileIngestionStatus.COMPLETED || extractionMetadata !== null) {
      return false;
    }
    const maxEntryCount = this.settings.get(fileSettingsRegistry.settings.archiveMaxEntryCount);
    const format = readArchiveFormat(archivePath);
    return format !== null && isArchiveLocked({ archivePath, format, maxEntryCount });
  }

  /** `signal` aborts when the caller hung up. */
  async run(
    request: ArchiveOperationRequest,
    signal?: AbortSignal,
  ): Promise<ArchiveOperationResult> {
    return archiveUnlockQueue.run(`${request.userId}:${request.fileId}`, () => {
      // The turn may come long after the caller left.
      signal?.throwIfAborted();
      return this.perform(request, signal);
    });
  }

  private async perform(
    request: ArchiveOperationRequest,
    signal: AbortSignal | undefined,
  ): Promise<ArchiveOperationResult> {
    const file = await this.findOwned(request);
    const result = emptyArchiveResult(file.filename);
    const barred = await this.barred(request.userId);
    if (barred !== null) {
      return { ...result, code: ArchiveResultCode.FAILED, reasonCode: barred };
    }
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
      ? this.deliver(file, request, opened, signal)
      : opened;
  }

  /** Null when the account may use files. Checked after the owner, so a foreign id stays "not found". */
  private async barred(userId: string): Promise<ArchiveBarReason | null> {
    try {
      const granted = await this.entitlements.getEntitlements(userId, { enforceTrial: false });
      return granted.isAdmin || granted.permissions.includes(Permission.FILES_USE)
        ? null
        : ArchiveBarReason.FILES_NOT_ALLOWED;
    } catch {
      this.logger.warn('barred: permissions could not be read, refusing');
      return ArchiveBarReason.PERMISSIONS_UNREAD;
    }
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
    signal: AbortSignal | undefined,
  ): Promise<ArchiveOperationResult> {
    const { settings } = fileSettingsRegistry;
    const maxEntries = this.settings.get(settings.archiveRepackMaxEntries);
    const files = await this.filesInside(file, request, maxEntries + 1);
    const result = { ...opened, ...(await this.skippedOf(file)), fileCount: files.length };
    if (files.length === 0) {
      return { ...result, code: ArchiveResultCode.NOTHING_TO_PACK };
    }
    if (request.action === ArchiveOperationAction.UNLOCK) {
      return { ...result, ...listed(request, files, maxEntries) };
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
    const password = outputPasswordOf(request, result.sourcePasswordIndex);
    return password !== undefined && !isUsablePassword(password, request.format)
      ? { ...result, code: ArchiveResultCode.NEW_PASSWORD_UNSUPPORTED }
      : this.underSlot(request, result, signal, () =>
          this.produce(file, request, files, password, signal),
        );
  }

  private async filesInside(
    file: File,
    { only }: ArchiveOperationRequest,
    limit: number,
  ): Promise<ArchiveChildFile[]> {
    const files = await this.filesRepository.findArchiveChildFiles(file.id, file.userId, limit);
    return only === undefined ? files : files.filter(({ id }) => only.includes(id));
  }

  /** Reserved last: a wrong password or an archive too large to pack is no file and no failure. */
  private async underSlot(
    { reservation, userId }: ArchiveOperationRequest,
    result: ArchiveOperationResult,
    signal: AbortSignal | undefined,
    make: () => Promise<ArchiveOutputFile>,
  ): Promise<ArchiveOperationResult> {
    const outcome = await this.slots.run<ArchiveOutputFile>({
      userId,
      reservation,
      make,
      signal,
      isDelivered: () => true,
      answerSchema: archiveOutputSchema,
    });
    if ('value' in outcome) {
      return { ...result, code: ArchiveResultCode.DELIVERED, output: outcome.value };
    }
    if ('planLimit' in outcome) {
      return { ...result, code: ArchiveResultCode.FAILED, planLimit: outcome.planLimit };
    }
    const isGone = outcome.miss === FileSlotMiss.GONE;
    return {
      ...result,
      code: isGone ? ArchiveResultCode.FAILED : ArchiveResultCode.STILL_PROCESSING,
    };
  }

  private async produce(
    file: File,
    request: ArchiveOperationRequest,
    files: ArchiveChildFile[],
    password: string | undefined,
    signal: AbortSignal | undefined,
  ): Promise<ArchiveOutputFile> {
    const [first, ...others] = files;
    // A few plain files asked for as themselves are handed back as themselves, not in one more archive.
    const asItself =
      request.action === ArchiveOperationAction.EXTRACT &&
      password === undefined &&
      request.format === undefined &&
      files.length <= this.settings.get(fileSettingsRegistry.settings.archiveLooseMaxFiles);
    return asItself && first
      ? {
          ...namedFile(first),
          sizeBytes: first.sizeBytes,
          encrypted: false,
          weakEncryption: false,
          ...(others.length === 0 ? {} : { others: others.map(namedFile) }),
        }
      : this.pack(file, request, files, password, signal);
  }

  private async pack(
    file: File,
    request: ArchiveOperationRequest,
    files: ArchiveChildFile[],
    password: string | undefined,
    signal: AbortSignal | undefined,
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
          provenance: provenanceToKeep(file.provenance),
        });
        return { ...stored, sizeBytes: packed.sizeBytes, encrypted, weakEncryption: zipCrypto };
      },
      signal,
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
