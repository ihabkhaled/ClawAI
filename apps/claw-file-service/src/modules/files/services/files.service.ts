import {
  BadRequestException,
  forwardRef,
  HttpStatus,
  Inject,
  Injectable,
  Logger,
} from '@nestjs/common';
import { type Response } from 'express';
import { RabbitMQService } from '@claw/shared-rabbitmq';
import { contentDispositionHeader, ContentDispositionType } from '@claw/shared-utilities';
import {
  EventPattern,
  type FileDeletedPayload,
  type FileDeletionReason,
  type FileDownloadedPayload,
  type FileDownloadMethod,
  FileOrigin,
  type FileProvenance,
  type FileUploadCompletedPayload,
  type FileUploadStartedPayload,
} from '@claw/shared-types';
import { type File, FileIngestionStatus, FilePurpose } from '../../../generated/prisma';
import { WEB_PICTURE_MIME_TYPE } from '../constants/web-picture.constants';
import { type StoreGeneratedAudioDto } from '../dto/store-generated-audio.dto';
import { type StoreGeneratedVideoDto } from '../dto/store-generated-video.dto';
import { BusinessException, EntityNotFoundException } from '../../../common/errors';
import { AccountDeletedError } from '../../../common/errors/account-deleted.error';
import {
  deleteFile,
  openStoredFile,
  readFile,
  readStoredFile,
  saveFile,
  sendStoredFile,
  writeStoredFile,
} from '../../../common/utilities';
import {
  copyIntoStorage,
  readStagedFile,
  storedFilePath,
  uniqueStoredName,
} from '../../../common/utilities/file-storage.utility';
import {
  isArchiveMimeType,
  resolveUploadMimeType,
} from '../../../common/utilities/archive-format.utility';
import {
  contentReadBudget,
  wholeFileMemoryBudget,
} from '../../../common/utilities/whole-file-memory-budget.utility';
import {
  sendJsonAndWait,
  sendJsonWithBase64Field,
} from '../../../common/utilities/streamed-json.utility';
import { type WorkbookCells } from '../../../common/types/sheet-rows.types';
import { type StoredFileStream } from '../../../common/types/stored-file.types';
import { extractCellsFromXlsx } from '../../../common/utilities/ooxml-parser.utility';
import {
  documentTextExtension,
  extractTextFromDocument,
} from '../../../common/utilities/document-text.utility';
import { normalizeImageUpload } from '../../../common/utilities/image-normalization.utility';
import {
  INLINE_IMAGE_MIME_TYPES,
  MAX_PUBLISHED_COPY_BYTES,
  PUBLISHABLE_COPY_MIME_TYPES,
} from '../constants/published-copy.constants';
import {
  EXTRACTION_NEVER_STARTED_MESSAGE,
  EXTRACTION_REQUIRED_MIME_TYPES,
  MIME_TYPE_XLSX,
  UNREAD_BINARY_TEXT_BY_MIME,
} from '../constants/file-processing.constants';
import { throwIfSecurityRefused } from '../../../common/utilities/security-verdict.utility';
import { DISK_ONLY_CONTENT_MIME_PREFIX } from '../constants/generated-video-stream.constants';
import { VIDEO_PROCESSING_STALE_MS } from '../constants/video-processing.constants';
import {
  isVideoPlaceholderRow,
  resolveEffectiveIngestionStatus,
  withOwnerFacingIngestionStatus,
  withPlaceholderMarker,
} from '../utilities/effective-ingestion.utility';
import { type PublishedCopyResult } from '../types/published-copy.types';
import { type PaginatedResult } from '../../../common/types';
import { AppConfig } from '../../../app/config/app.config';
import { FilesRepository } from '../repositories/files.repository';
import { FileChunksRepository } from '../repositories/file-chunks.repository';
import { FileSecurityManager } from '../managers/file-security.manager';
import { ChunkedUploadManager } from '../managers/chunked-upload.manager';
import { FileRemovalManager } from '../managers/file-removal.manager';
import {
  type ChunkedUploadAbortResult,
  type ChunkedUploadStatus,
} from '../types/chunked-upload.types';
import { type CompleteChunkedUploadDto } from '../dto/chunked-upload.dto';
import { type UploadFileDto } from '../dto/upload-file.dto';
import { toSttHintInput } from '../utilities/stt-hints.utility';
import { type ListFilesQueryDto } from '../dto/list-files-query.dto';
import {
  type CreateInternalFileBody,
  type FileContentOptions,
  type FileIngestionState,
  type InternalFileContentResponse,
  type OwnedFileBytes,
} from '../types/internal-file.types';
import {
  ALLOWED_MIME_TYPES,
  type CreateFileData,
  type DerivedFile,
  type ExtractedTextResult,
  type FileRow,
  MAX_FILE_SIZE,
  type ScanFileResult,
  type SiblingStoredExtra,
  type SiblingStoredFile,
} from '../types/files.types';
import { type ExtractTextDto } from '../dto/extract-text.dto';
import { type ScanFileDto } from '../dto/scan-file.dto';
import { type PdfExtractionResult } from '../../../common/types/ocr.types';
import {
  EXTRACT_TEXT_SCAN_MIME_BY_EXTENSION,
  EXTRACT_TEXT_SCAN_NAME,
  SCAN_ONLY_MAX_BASE64_LENGTH,
  SCAN_ONLY_MAX_DECODED_BYTES,
} from '../constants/byte-scan.constants';
import {
  DOCUMENT_TEXT_MAX_CHARS,
  EXTRACT_TEXT_SCANNED_PAGE_MIN_CHARS,
} from '../constants/extract-text.constants';
import { extractTextFromPdf } from '../../../common/utilities/pdf-parser.utility';
import { PdfUnreadableError } from '../../../common/errors/pdf-unreadable.error';
import { PdfPasswordProtectedError } from '../../../common/errors/pdf-password-protected.error';
import { isDamagedPdfError, isPdfPasswordError } from '../utilities/pdf-read-error.utility';
import { type SttHintInput } from '../types/stt-accuracy.types';
import { FileProcessingManager } from '../managers/file-processing.manager';
import { readVideoMediaSummary } from '../utilities/video-media-summary.utility';
import { creditRefusalPart } from '../utilities/transcription-credit-refusal.utility';
import { type FileProcessingContract } from '../types/zip-expansion.types';
import { type FileListRow } from '../types/archive-entries.types';
import { type RemovableFile } from '../types/file-removal.types';
import {
  type ChunkPreview,
  type FileOwnerRef,
  type OwnerFileView,
} from '../types/owner-file-view.types';
import { toChunkPreview } from '../utilities/chunk-preview.utility';
import { toOwnerFileView } from '../utilities/owner-file-view.utility';
import { provenanceToKeep } from '../utilities/file-provenance.utility';
import { storedFileId } from '../utilities/stored-file-id.utility';
import { PRISMA_UNIQUE_VIOLATION } from '../constants/stored-file-id.constants';
import { LINK_STORED_ONLY_TEXT } from '../constants/link-file.constants';
import { isStoredOnlyOnHandBack } from '../utilities/link-file.utility';

@Injectable()
export class FilesService {
  private readonly logger = new Logger(FilesService.name);

  constructor(
    private readonly filesRepository: FilesRepository,
    private readonly fileChunksRepository: FileChunksRepository,
    private readonly rabbitMQService: RabbitMQService,
    private readonly fileSecurityManager: FileSecurityManager,
    private readonly chunkedUploadManager: ChunkedUploadManager,
    // Typed as the contract rather than the class for the same ESM reason
    // documented on FileProcessingContract: a class-typed parameter is emitted
    // into `design:paramtypes` and read while the module graph is still
    // evaluating. Do not widen it back to the class type.
    @Inject(forwardRef(() => FileProcessingManager))
    private readonly fileProcessingManager: FileProcessingContract,
    private readonly fileRemovalManager: FileRemovalManager,
  ) {}

  /**
   * Stream 22 — service-to-service upload entry-point used by
   * claw-workspace-service for Gmail attachments. Runs the full
   * FileSecurityManager pipeline (ClamAV + magic byte + extension blocklist).
   */
  async createInternalFile(
    body: CreateInternalFileBody,
    options: { handBack?: boolean } = {},
  ): Promise<FileRow> {
    const provenance = provenanceToKeep(body.provenance);
    this.logger.log(
      `createInternalFile: ingest mimeType=${body.mimeType} sourceObjectId=${body.sourceWorkspaceObjectId ?? 'none'}`,
    );
    this.validateMimeType(body.mimeType);
    const buffer = Buffer.from(body.contentBase64, 'base64');
    this.validateFileSize(buffer.length);
    return this.withinMemoryBudget('internal ingest', buffer.length, async () => {
      const declaredMimeType = await resolveUploadMimeType(body.mimeType, buffer);
      await this.runSecurityChecks(body.filename, declaredMimeType, buffer);
      // HEIC / AVIF / TIFF / BMP are stored as the JPEG every model can read.
      const stored = await normalizeImageUpload({
        filename: body.filename,
        mimeType: declaredMimeType,
        buffer,
      });
      const safeName = this.fileSecurityManager.getSanitizedFilename(stored.filename);
      // Written without blocking, like every upload: a synchronous write stalls every request.
      const storagePath = await writeStoredFile(uniqueStoredName(safeName), stored.buffer);
      const file = await this.createRow({
        userId: body.userId,
        filename: safeName,
        mimeType: stored.mimeType,
        sizeBytes: stored.buffer.length,
        storagePath,
        content: stored.converted ? stored.buffer.toString('base64') : body.contentBase64,
        retentionExpiresAt: this.computeRetentionExpiry(),
        ...(provenance === undefined ? {} : { provenance }),
      });
      this.publishUploadCompleted(file);
      await this.readUnlessHandedBack(file, options.handBack === true);
      return file;
    });
  }

  /** A file handed back to its asker is kept, not read, when reading it could cost credit (ADR-315). */
  private async readUnlessHandedBack(file: FileRow, handBack: boolean): Promise<void> {
    if (!handBack || !isStoredOnlyOnHandBack(file.mimeType)) {
      this.startExtraction(file);
      return;
    }
    await this.keepUnread(file);
  }

  /** The row ends here: no job follows it, and what a model is shown says so. */
  private async keepUnread(file: FileRow): Promise<void> {
    await this.filesRepository.saveExtractionResult(file.id, {
      extractedText: LINK_STORED_ONLY_TEXT,
      extractionError: null,
      status: FileIngestionStatus.COMPLETED,
    });
  }

  /**
   * A file made from the user's own files (a conversion, an edit): scanned like an upload, then
   * judged by `verify` (it throws for a file that must not be handed over), then kept byte for byte.
   * An upload's image is turned into JPEG; an asked-for TIFF must stay a TIFF.
   */
  async storeDerivedFile(
    derived: DerivedFile,
    verify: (bytes: Buffer) => Promise<void>,
  ): Promise<FileRow> {
    const { userId, filename, mimeType, stagedPath, sizeBytes, provenance } = derived;
    this.validateFileSize(sizeBytes);
    return this.withinMemoryBudget('derived file', sizeBytes, async () => {
      const buffer = await readStagedFile(stagedPath);
      await this.runSecurityChecks(filename, mimeType, buffer);
      await verify(buffer);
      const safeName = this.fileSecurityManager.getSanitizedFilename(filename);
      const storagePath = await writeStoredFile(uniqueStoredName(safeName), buffer);
      const file = await this.createRow({
        userId,
        filename: safeName,
        mimeType,
        sizeBytes: buffer.length,
        storagePath,
        // An archive is only downloaded; everything else can be attached to a later turn.
        content: isArchiveMimeType(mimeType) ? null : buffer.toString('base64'),
        retentionExpiresAt: this.computeRetentionExpiry(),
        ...(provenance === null ? {} : { provenance }),
      });
      this.publishUploadCompleted(file);
      await this.readUnlessHandedBack(file, true);
      return file;
    });
  }

  async uploadFile(userId: string, dto: UploadFileDto): Promise<OwnerFileView> {
    // Checked before the line below: only an allowlisted type is written to the log.
    this.validateMimeType(dto.mimeType);
    this.logger.log(
      `uploadFile: uploading a file (${dto.mimeType}, ${String(dto.sizeBytes)} bytes) for user ${userId}`,
    );
    this.validateFileSize(dto.sizeBytes);
    const contentBuffer = dto.content ? Buffer.from(dto.content, 'base64') : Buffer.alloc(0);
    this.validateDecodedFileSize(dto.sizeBytes, contentBuffer.length);

    return toOwnerFileView(await this.persistUploadedFile(userId, dto, contentBuffer));
  }

  /**
   * Opens a chunked-upload session for a file above the single-shot threshold.
   * The client uploads chunks with `uploadChunk`, polls `getChunkedUploadStatus`
   * to resume after a dropped connection, then calls `completeChunkedUpload`.
   */
  initChunkedUpload(
    userId: string,
    args: { filename: string; mimeType: string; sizeBytes: number; totalChunks: number },
  ): ChunkedUploadStatus {
    this.validateMimeType(args.mimeType);
    this.validateFileSize(args.sizeBytes);
    return this.chunkedUploadManager.init(userId, args);
  }

  uploadChunk(
    userId: string,
    uploadId: string,
    index: number,
    base64Content: string,
  ): ChunkedUploadStatus {
    return this.chunkedUploadManager.receiveChunk(userId, uploadId, index, base64Content);
  }

  getChunkedUploadStatus(userId: string, uploadId: string): ChunkedUploadStatus {
    return this.chunkedUploadManager.getStatus(userId, uploadId);
  }

  /** Owner-only, idempotent: frees an abandoned session's temp chunks now, not at TTL. */
  abortChunkedUpload(userId: string, uploadId: string): ChunkedUploadAbortResult {
    return this.chunkedUploadManager.abort(userId, uploadId);
  }

  /**
   * Reassembles every chunk and runs the SAME security + persistence pipeline
   * as a single-shot upload — a payload split across chunk boundaries is
   * scanned whole, never per-chunk.
   *
   * The row is written after `prepareChunkedUpload` has returned, so the
   * reassembled bytes are already unreachable while the base64 copy goes to the
   * database: only one whole copy of the file is held per upload at that point.
   */
  async completeChunkedUpload(
    userId: string,
    uploadId: string,
    speech: CompleteChunkedUploadDto = {},
  ): Promise<OwnerFileView> {
    // Reading the pieces, the checks and the database write each hold the whole file; finishing
    // several large uploads together peaked the service near 1.5 GB. This one waits for its place
    // in the memory budget BEFORE any piece is read (a stranger's session throws here, as before).
    const sizeBytes = this.chunkedUploadManager.declaredSizeBytes(userId, uploadId);
    return this.withinMemoryBudget(uploadId, sizeBytes, async () => {
      const record = await this.prepareChunkedUpload(userId, uploadId);
      return toOwnerFileView(await this.saveUploadRecord(record, toSttHintInput(speech)));
    });
  }

  private withinMemoryBudget<T>(
    label: string,
    sizeBytes: number,
    task: () => Promise<T>,
  ): Promise<T> {
    if (wholeFileMemoryBudget.wouldWait(sizeBytes)) {
      this.logger.log(
        `withinMemoryBudget: ${label} (${String(sizeBytes)} bytes) waits for memory, ${String(wholeFileMemoryBudget.queued)} already queued`,
      );
    }
    return wholeFileMemoryBudget.run(sizeBytes, task);
  }

  /**
   * A missing, unfinished or someone else's session throws in `reassemble` and is
   * kept, as before; once the bytes are read, the session goes whatever happens next.
   */
  private async prepareChunkedUpload(userId: string, uploadId: string): Promise<CreateFileData> {
    const { manifest, buffer } = await this.chunkedUploadManager.reassemble(userId, uploadId);
    this.logger.log(
      `completeChunkedUpload: reassembled ${String(manifest.totalChunks)} chunks (${String(buffer.length)} bytes)`,
    );
    try {
      return await this.prepareUpload(userId, manifest.filename, manifest.mimeType, buffer);
    } finally {
      this.chunkedUploadManager.cleanup(uploadId);
    }
  }

  /** Shared tail of every upload path: resolve mime, scan, store, create the row, publish, extract. */
  private async persistUploadedFile(
    userId: string,
    dto: UploadFileDto,
    contentBuffer: Buffer,
  ): Promise<FileRow> {
    return this.withinMemoryBudget('upload', contentBuffer.length, async () => {
      const record = await this.prepareUpload(userId, dto.filename, dto.mimeType, contentBuffer);
      return this.saveUploadRecord({ ...record, purpose: dto.purpose }, toSttHintInput(dto));
    });
  }

  /** Resolve mime, scan, store the bytes on disk; returns the row to create, base64 copy included. */
  private async prepareUpload(
    userId: string,
    filename: string,
    declaredMimeType: string,
    contentBuffer: Buffer,
  ): Promise<CreateFileData> {
    this.publishUploadStarted({
      fileId: '',
      userId,
      filename,
      mimeType: declaredMimeType,
      sizeBytes: contentBuffer.length,
    });

    // An archive labelled octet-stream is stored, checked and expanded as the
    // archive it is; a declared archive MIME the bytes contradict is rejected
    // by the magic-byte check below.
    const resolvedMimeType = await resolveUploadMimeType(declaredMimeType, contentBuffer);
    await this.runSecurityChecks(filename, resolvedMimeType, contentBuffer);

    // The bytes were scanned as sent; a HEIC / AVIF / TIFF / BMP is then stored
    // as the JPEG every vision provider and browser can read (rule 42 item 8).
    const stored = await normalizeImageUpload({
      filename,
      mimeType: resolvedMimeType,
      buffer: contentBuffer,
    });
    const safeName = this.fileSecurityManager.getSanitizedFilename(stored.filename);
    // Written without blocking: a synchronous 45 MB write stalled every other request.
    const storagePath = await writeStoredFile(uniqueStoredName(safeName), stored.buffer);
    return {
      userId,
      filename: safeName,
      mimeType: stored.mimeType,
      sizeBytes: stored.buffer.length,
      storagePath,
      content: stored.buffer.length > 0 ? stored.buffer.toString('base64') : null,
      retentionExpiresAt: this.computeRetentionExpiry(),
    };
  }

  /** Create the row, then publish and start extraction, as every upload path does. */
  private async saveUploadRecord(record: CreateFileData, hints?: SttHintInput): Promise<FileRow> {
    const file = await this.createRow(record);
    this.logger.log(`persistUploadedFile: uploaded file ${file.id} (security checks passed)`);
    this.publishUploadCompleted(file);
    this.startExtraction(file, hints);
    return file;
  }

  /**
   * The row for bytes already on disk. An upload that finishes after its owner's account was deleted
   * is refused, and its bytes go too: with no row, nothing would ever remove them (ADR-266).
   */
  private async createRow(data: CreateFileData): Promise<FileRow> {
    let file: FileRow | null;
    try {
      file = await this.filesRepository.create(data);
    } catch (error: unknown) {
      return this.sameStoreRow(data, error);
    }
    if (file === null) {
      deleteFile(data.storagePath);
      throw new AccountDeletedError();
    }
    return file;
  }

  /** One store sent twice at the same time: the later one drops its copy of the bytes for the row that won. */
  private async sameStoreRow(data: CreateFileData, error: unknown): Promise<FileRow> {
    if (data.id === undefined || Reflect.get(Object(error), 'code') !== PRISMA_UNIQUE_VIOLATION) {
      throw error;
    }
    deleteFile(data.storagePath);
    const kept = await this.filesRepository.findRowById(data.id);
    if (kept === null) {
      throw error;
    }
    this.logger.log(`sameStoreRow: ${kept.id} was stored by an earlier call`);
    return kept;
  }

  /**
   * Kicks off text extraction for a freshly stored file.
   *
   * Deliberately not awaited. OCR on a scanned PDF runs to the OCR_TIMEOUT_MS
   * ceiling (30s by default), and holding the upload response open for that long
   * would break the picker. The row is created PENDING and the manager drives it
   * to COMPLETED or FAILED; readers wait on that status rather than on this call.
   *
   * This is the wiring whose absence caused every "I can't read the attached
   * file" reply: FileProcessingManager existed and was correct, but nothing on
   * the upload path ever called it.
   */
  private startExtraction(file: FileRow, hints?: SttHintInput): void {
    void (
      hints === undefined
        ? this.fileProcessingManager.processFile(file)
        : this.fileProcessingManager.processFile(file, hints)
    ).catch((error: unknown) => {
      // processFile already records FAILED and publishes the failure event; this
      // catch exists only so an unexpected throw cannot become an unhandled
      // rejection and take the process down.
      const message = error instanceof Error ? error.message : 'Unknown extraction error';
      this.logger.error(
        `startExtraction: fileId=${file.id} threw outside processFile — ${message}`,
      );
      // Left alone the row stays PENDING for ever (production had 14); the age sweep is the net,
      // this ends it now with a reason.
      return this.endUnstartedExtraction(file.id);
    });
  }

  private async endUnstartedExtraction(fileId: string): Promise<void> {
    try {
      await this.filesRepository.failIfUnfinished(fileId, EXTRACTION_NEVER_STARTED_MESSAGE);
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'Unknown error';
      this.logger.error(`endUnstartedExtraction: fileId=${fileId} not ended — ${message}`);
    }
  }

  private publishUploadStarted(args: {
    fileId: string;
    userId: string;
    filename: string;
    mimeType: string;
    sizeBytes: number;
  }): void {
    const payload: FileUploadStartedPayload = {
      fileId: args.fileId,
      userId: args.userId,
      filename: args.filename,
      mimeType: args.mimeType,
      sizeBytes: args.sizeBytes,
      timestamp: new Date().toISOString(),
    };
    void this.rabbitMQService.publish(EventPattern.FILE_UPLOAD_STARTED, payload);
  }

  // Publishes BOTH the new FILE_UPLOAD_COMPLETED (canonical) and the legacy
  // FILE_UPLOADED (deprecated, kept for one release cycle). New consumers
  // should subscribe to FILE_UPLOAD_COMPLETED; existing consumers continue to
  // work without changes.
  private publishUploadCompleted(file: FileRow): void {
    // The new + legacy payload shapes share the same field set (alias type in
    // shared-types). threadId is unknown at this layer — pass empty string.
    const completedPayload: FileUploadCompletedPayload = {
      fileId: file.id,
      threadId: '',
      userId: file.userId,
      fileName: file.filename,
      mimeType: file.mimeType,
      sizeBytes: file.sizeBytes,
      timestamp: new Date().toISOString(),
    };
    void this.rabbitMQService.publish(EventPattern.FILE_UPLOAD_COMPLETED, completedPayload);
    // Backward-compat — same payload shape, deprecated pattern.
    void this.rabbitMQService.publish(EventPattern.FILE_UPLOADED, completedPayload);
  }

  /**
   * Scans bytes another part of this service fetched, before anything parses them (rule 73, ADR-315).
   * Throws the shared refusal (422, or 503 when the scanner is the sole failing check).
   */
  async scanBeforeUse(filename: string, mimeType: string, buffer: Buffer): Promise<void> {
    await this.withinMemoryBudget('scan before use', buffer.length, () =>
      this.runSecurityChecks(filename, mimeType, buffer),
    );
  }

  /** The owner's stored file as bytes, null when there is none for this user (ADR-315). */
  async readOwnedFile(
    fileId: string,
    userId: string,
    maxBytes: number,
  ): Promise<OwnedFileBytes | null> {
    const file = await this.filesRepository.findById(fileId, { metadataOnly: true });
    if (file === null || file.userId !== userId) {
      return null;
    }
    const buffer = file.sizeBytes > maxBytes ? null : await readStoredFile(file.storagePath);
    const provenance = provenanceToKeep(file.provenance);
    return {
      filename: file.filename,
      mimeType: file.mimeType,
      buffer,
      ...(provenance === undefined ? {} : { provenance }),
    };
  }

  /**
   * The upload pipeline's one entry: filename, magic bytes, archive shape, ClamAV. Throws the shared
   * refusal (422, or 503 when the scanner is the sole failing check). Rule 73: a refusal is never logged
   * with the file's name.
   */
  private async runSecurityChecks(
    filename: string,
    mimeType: string,
    buffer: Buffer,
  ): Promise<void> {
    const result = await this.fileSecurityManager.runAllChecks(filename, mimeType, buffer);
    if (result.antivirusUnavailable) {
      // Fail closed, but say so as a retryable outage, not as a verdict on the
      // file — and never with the raw socket error, which names an internal IP.
      this.logger.warn('runSecurityChecks: REFUSED a file — antivirus unavailable');
    } else if (!result.passed) {
      const reasons = result.checks
        .filter((c) => !c.passed)
        .map((c) => `${c.name}: ${c.reason}`)
        .join('; ');
      this.logger.warn(`runSecurityChecks: REJECTED a file — ${reasons}`);
    }
    throwIfSecurityRefused(result);
  }

  async getFiles(userId: string, query: ListFilesQueryDto): Promise<PaginatedResult<FileListRow>> {
    this.logger.debug(
      `getFiles: listing files for user ${userId} — page=${String(query.page)}, limit=${String(query.limit)}, search=${query.search ?? 'none'}, parentId=${query.parentId ?? 'none'}`,
    );
    // One clock for the status filter and the status shown, so a row near the
    // placeholder ceiling cannot be filtered as one status and shown as another.
    const now = Date.now();
    const filters = {
      userId,
      ingestionStatus: query.ingestionStatus,
      now,
      search: query.search,
      parentFileId: query.parentId ?? null,
    };

    const [files, total] = await Promise.all([
      this.filesRepository.findAll(filters, query.page, query.limit),
      this.filesRepository.countAll(filters),
    ]);
    const ids = files.map((file) => file.id);
    const [childCounts, placeholderIds] = await Promise.all([
      this.filesRepository.countChildrenByParent(ids),
      this.filesRepository.findPlaceholderIds(ids),
    ]);

    this.logger.debug(
      `getFiles: returned ${String(files.length)} of ${String(total)} files for user ${userId}`,
    );
    return {
      // Owner-facing: the same effective status the internal readiness check
      // reports (rule 42 items 12/15), bounded so a lost job never pins the
      // list's poll open forever.
      data: files.map((file) => ({
        ...toOwnerFileView(
          withOwnerFacingIngestionStatus(withPlaceholderMarker(file, placeholderIds), now),
        ),
        childCount: childCounts.get(file.id) ?? 0,
      })),
      meta: {
        total,
        page: query.page,
        limit: query.limit,
        totalPages: Math.ceil(total / query.limit),
      },
    };
  }

  async getFile(id: string, userId: string): Promise<OwnerFileView> {
    this.logger.debug(`getFile: fetching file ${id} for user ${userId}`);
    const file = await this.filesRepository.findById(id, { metadataOnly: true });
    if (!file) {
      throw new EntityNotFoundException('File', id);
    }
    this.validateOwnership(file, userId);
    this.logger.debug(`getFile: found file ${id} (${file.mimeType})`);
    const placeholderIds = await this.filesRepository.findPlaceholderIds([id]);
    return toOwnerFileView(
      withOwnerFacingIngestionStatus(withPlaceholderMarker(file, placeholderIds)),
    );
  }

  async getFileContent(
    id: string,
    userId: string,
    options: FileContentOptions = { includeContent: true },
  ): Promise<InternalFileContentResponse> {
    this.logger.debug(`getFileContent: fetching owned content for file ${id}, user ${userId}`);
    const file = await this.filesRepository.findRowById(id);
    if (file?.userId !== userId) {
      throw new EntityNotFoundException('File', id);
    }
    const status = this.healLegacyRowIfNeeded(file);
    const media = readVideoMediaSummary(file.mimeType, file.extractionMetadata);
    return {
      id: file.id,
      filename: file.filename,
      mimeType: file.mimeType,
      content: options.includeContent ? await this.filesRepository.findStoredContent(id) : null,
      extractedText: file.extractedText,
      ingestionStatus: status,
      extractionError: file.extractionError,
      ...(media === null ? {} : { media }),
    };
  }

  /**
   * `getFileContent`, written to the response with a bounded amount of memory (2026-11-30). The
   * answer holds the row's text, so it waits for a place in the read budget and keeps it until the
   * reader has everything. The bytes are encoded from the stored file as they go out: loading the
   * `content` column put a 60 MB string, the driver's copies of it and a 110 MB JSON string in
   * memory for one 45 MB file. A stranger's id is refused before anything waits.
   */
  async sendFileContent(
    id: string,
    userId: string,
    options: FileContentOptions,
    res: Response,
  ): Promise<void> {
    const owner = await this.filesRepository.findById(id, { metadataOnly: true });
    if (owner?.userId !== userId) {
      throw new EntityNotFoundException('File', id);
    }
    if (contentReadBudget.wouldWait(owner.sizeBytes)) {
      this.logger.log(
        `sendFileContent: ${id} (${String(owner.sizeBytes)} bytes) waits for memory, ${String(contentReadBudget.queued)} already queued`,
      );
    }
    await contentReadBudget.run(owner.sizeBytes, () => this.writeFileContent(owner, options, res));
  }

  private async writeFileContent(
    file: OwnerFileView,
    options: FileContentOptions,
    res: Response,
  ): Promise<void> {
    const { id, userId } = file;
    // A reader that gave up while it waited is not worth reading a large row for.
    if (res.destroyed) {
      return;
    }
    // A generated video is stored as a file only (no base64 column, so no 67 MB string in the database);
    // its bytes are still read from disk, or a chat that attaches it would see an empty file.
    const hasBytes =
      options.includeContent &&
      (file.mimeType.startsWith(DISK_ONLY_CONTENT_MIME_PREFIX) ||
        (await this.filesRepository.hasStoredContent(id)));
    const stored = hasBytes ? await this.openStoredContent(file) : null;
    if (hasBytes && stored === null) {
      // No copy on disk to read: the stored base64 column is the only one left.
      await sendJsonAndWait(res, await this.getFileContent(id, userId));
      return;
    }
    const answer = await this.getFileContent(id, userId, { includeContent: false });
    if (stored === null) {
      await sendJsonAndWait(res, answer);
      return;
    }
    const { content: _omitted, ...withoutContent } = answer;
    await sendJsonWithBase64Field(res, withoutContent, 'content', stored.stream, stored.sizeBytes);
  }

  /** Read from the stored file itself, never from the text kept beside it. */
  async getWorkbookCells(id: string, userId: string): Promise<WorkbookCells> {
    const file = await this.filesRepository.findById(id, { metadataOnly: true });
    if (file?.userId !== userId || file.mimeType !== MIME_TYPE_XLSX) {
      throw new EntityNotFoundException('Workbook', id);
    }
    this.logger.debug(`getWorkbookCells: reading the cells of ${id}`);
    return contentReadBudget.run(file.sizeBytes, () =>
      extractCellsFromXlsx(storedFilePath(file.storagePath), DOCUMENT_TEXT_MAX_CHARS),
    );
  }

  private async openStoredContent(file: OwnerFileView): Promise<StoredFileStream | null> {
    try {
      return await openStoredFile(file.storagePath);
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'unreadable';
      this.logger.warn(`openStoredContent: fileId=${file.id} not readable on disk — ${message}`);
      return null;
    }
  }

  /**
   * Re-extracts a row that predates the extraction pipeline, on first use.
   *
   * Every file uploaded before this pipeline was wired sits at COMPLETED with no
   * text, because the old schema defaulted the column to COMPLETED and nothing
   * ever ran. Those rows are not migrated in bulk: a migration that flipped them
   * all to PENDING would leave them PENDING forever, and the file-list poller
   * runs for as long as any row is unfinished.
   *
   * So history heals one file at a time, when someone actually attaches it. The
   * caller is told PROCESSING rather than COMPLETED, which routes it into the
   * same bounded wait a fresh upload uses.
   */
  private healLegacyRowIfNeeded(file: FileRow): FileIngestionStatus {
    const alreadyResolved =
      file.ingestionStatus !== FileIngestionStatus.COMPLETED || file.extractedText !== null;
    if (alreadyResolved || !this.needsTextExtraction(file.mimeType)) {
      return file.ingestionStatus;
    }
    this.logger.log(
      `healLegacyRowIfNeeded: fileId=${file.id} predates extraction (${file.mimeType}) — re-extracting on demand`,
    );
    this.startExtraction(file);
    return FileIngestionStatus.PROCESSING;
  }

  // Text files were always readable as-is, so a legacy text row needs nothing.
  // Only formats whose bytes are meaningless to a model are worth re-running.
  private needsTextExtraction(mimeType: string): boolean {
    return (
      EXTRACTION_REQUIRED_MIME_TYPES.has(mimeType) ||
      mimeType.startsWith('image/') ||
      mimeType.startsWith('video/')
    );
  }

  /**
   * Whether extraction has finished, without shipping the text back.
   *
   * Chat-service polls this before assembling a turn, so a message sent the
   * instant an upload returns does not race the extractor. Kept separate from
   * {@link getFileContent} because a readiness poll must stay cheap — the text
   * for a large PDF is megabytes, and a caller checking a boolean should not
   * pay for it on every attempt.
   */
  async getIngestionState(id: string, userId: string): Promise<FileIngestionState> {
    // Polled every few seconds while a turn waits: never the stored bytes or the chunks.
    const file = await this.filesRepository.findRowById(id);
    if (file?.userId !== userId) {
      throw new EntityNotFoundException('File', id);
    }
    this.healStalledVideoIfNeeded(file);
    return {
      id: file.id,
      filename: file.filename,
      mimeType: file.mimeType,
      ingestionStatus: resolveEffectiveIngestionStatus(file),
      extractionError: file.extractionError,
      extractedTextLength: file.extractedText?.length ?? 0,
      ...creditRefusalPart(file),
    };
  }

  /**
   * Batch 7 — a video row still carrying its placeholder long after its last
   * write (uploaded before the video job existed, or a job lost to a restart)
   * is re-queued when someone actually polls it. Never a bulk migration (rule
   * 42 item 10). Started, not awaited (item 3). A duplicate is harmless: the
   * job is idempotent and holds a per-file lock.
   */
  private healStalledVideoIfNeeded(file: FileRow): void {
    const stalled =
      isVideoPlaceholderRow(file) &&
      file.ingestionStatus === FileIngestionStatus.COMPLETED &&
      file.extractionError === null &&
      Date.now() - file.updatedAt.getTime() > VIDEO_PROCESSING_STALE_MS;
    if (!stalled) {
      return;
    }
    this.logger.log(
      `healStalledVideoIfNeeded: fileId=${file.id} placeholder is stale — re-queuing`,
    );
    void this.fileProcessingManager.requestVideoProcessing(file).catch((error: unknown) => {
      const message = error instanceof Error ? error.message : 'unknown error';
      this.logger.error(`healStalledVideoIfNeeded: fileId=${file.id} re-queue failed — ${message}`);
    });
  }

  async deleteFile(id: string, userId: string): Promise<OwnerFileView> {
    this.logger.log(`deleteFile: deleting file ${id} for user ${userId}`);
    const file = await this.filesRepository.findById(id, { metadataOnly: true });
    if (!file) {
      throw new EntityNotFoundException('File', id);
    }
    this.validateOwnership(file, userId);

    // An archive takes everything extracted from it along; each removed file gets its own event.
    await this.fileRemovalManager.removeTree(file, (removed) =>
      this.publishFileDeleted(removed, userId, 'USER'),
    );
    this.logger.log(
      `deleteFile: completed — fileId=${id}, mimeType=${file.mimeType}, sizeBytes=${String(file.sizeBytes)}`,
    );
    return toOwnerFileView(file);
  }

  // Slice D backend 3 — file-deletion lifecycle event.
  // Published by user-driven deletes (reason='USER'). The retention sweeper
  // publishes its own FILE_DELETED via the FileRetentionSweeperManager so
  // every delete path lands a single canonical event in the audit trail.
  private publishFileDeleted(
    file: RemovableFile,
    deletedBy: string,
    reason: FileDeletionReason,
  ): void {
    const payload: FileDeletedPayload = {
      fileId: file.id,
      userId: file.userId,
      filename: file.filename,
      deletedBy,
      reason,
      timestamp: new Date().toISOString(),
    };
    void this.rabbitMQService.publish(EventPattern.FILE_DELETED, payload);
  }

  async getChunks(id: string, userId: string): Promise<ChunkPreview[]> {
    this.logger.debug(`getChunks: fetching chunks for file ${id}, user ${userId}`);
    const file = await this.filesRepository.findById(id, { metadataOnly: true });
    if (!file) {
      throw new EntityNotFoundException('File', id);
    }
    this.validateOwnership(file, userId);

    const chunks = await this.fileChunksRepository.findByFileId(id);
    this.logger.debug(`getChunks: returned ${String(chunks.length)} chunks for file ${id}`);
    return toChunkPreview(chunks);
  }

  private validateMimeType(mimeType: string): void {
    if (!(ALLOWED_MIME_TYPES as readonly string[]).includes(mimeType)) {
      throw new BusinessException(
        `MIME type '${mimeType}' is not allowed. Allowed types: ${ALLOWED_MIME_TYPES.join(', ')}`,
        'INVALID_MIME_TYPE',
        HttpStatus.BAD_REQUEST,
      );
    }
  }

  private validateFileSize(sizeBytes: number): void {
    if (sizeBytes > MAX_FILE_SIZE) {
      throw new BusinessException(
        `File size ${sizeBytes} exceeds maximum of ${MAX_FILE_SIZE} bytes (50MB)`,
        'FILE_TOO_LARGE',
        HttpStatus.BAD_REQUEST,
      );
    }
  }

  private validateDecodedFileSize(declaredSizeBytes: number, decodedSizeBytes: number): void {
    this.validateFileSize(decodedSizeBytes);
    if (declaredSizeBytes !== decodedSizeBytes) {
      throw new BusinessException(
        `Declared file size ${String(declaredSizeBytes)} does not match decoded size ${String(decodedSizeBytes)}`,
        'FILE_SIZE_MISMATCH',
        HttpStatus.BAD_REQUEST,
      );
    }
  }

  async downloadFile(id: string, userId: string, res: Response): Promise<void> {
    this.logger.debug(`downloadFile: downloading file ${id}`);
    // The bytes are read from disk; the stored base64 copy is not needed.
    const file = await this.filesRepository.findById(id, { metadataOnly: true });
    if (!file) {
      throw new EntityNotFoundException('File', id);
    }
    this.validateOwnership(file, userId);

    const sizeBytes = await this.streamStoredFile(file, res, 'private, max-age=3600');
    this.logger.debug(`downloadFile: completed — fileId=${id}, bytes=${String(sizeBytes)}`);
    this.publishFileDownloaded(file, userId, 'BROWSER');
  }

  async downloadFilePublic(id: string, res: Response): Promise<void> {
    this.logger.debug(`downloadFilePublic: downloading public file ${id}`);
    const file = await this.filesRepository.findById(id, { metadataOnly: true });
    if (!file) {
      throw new EntityNotFoundException('File', id);
    }

    const sizeBytes = await this.streamStoredFile(file, res, 'public, max-age=86400');
    this.logger.debug(`downloadFilePublic: completed — fileId=${id}, bytes=${String(sizeBytes)}`);
    // Internal route — downloadedBy is 'system' (the service token).
    this.publishFileDownloaded(file, 'system', 'INTERNAL_API');
  }

  /**
   * Sends the stored bytes from disk as a stream; a raster image shows inline, anything else downloads.
   * An SVG is an attachment, never inline, and `nosniff` stops a browser from reading a type into the bytes.
   */
  private async streamStoredFile(
    file: OwnerFileView,
    res: Response,
    cacheControl: string,
  ): Promise<number> {
    const { stream, sizeBytes } = await openStoredFile(file.storagePath);
    const isInlineImage = INLINE_IMAGE_MIME_TYPES.has(file.mimeType);
    const disposition = isInlineImage
      ? ContentDispositionType.INLINE
      : ContentDispositionType.ATTACHMENT;

    res.set({
      'Content-Type': file.mimeType,
      'Content-Disposition': contentDispositionHeader(disposition, file.filename),
      'Content-Length': String(sizeBytes),
      'Cache-Control': cacheControl,
      'X-Content-Type-Options': 'nosniff',
    });
    await sendStoredFile(stream, res);
    return sizeBytes;
  }

  // Slice D backend 3 — file-download lifecycle event.
  // downloadMethod = 'BROWSER' for the user-facing /files/download/:id route,
  // 'INTERNAL_API' for /internal/files/download/* + /download-internal/:id.
  private publishFileDownloaded(
    file: FileOwnerRef,
    downloadedBy: string,
    downloadMethod: FileDownloadMethod,
  ): void {
    const payload: FileDownloadedPayload = {
      fileId: file.id,
      userId: file.userId,
      downloadedBy,
      downloadMethod,
      timestamp: new Date().toISOString(),
    };
    void this.rabbitMQService.publish(EventPattern.FILE_DOWNLOADED, payload);
  }

  async storeImage(data: {
    userId: string;
    filename: string;
    mimeType: string;
    base64Data: string;
    expiresAt?: Date;
    idempotencyKey?: string;
  }): Promise<{ fileId: string }> {
    this.logger.log(`storeImage: storing an image (${data.mimeType}) for user ${data.userId}`);
    this.validateMimeType(data.mimeType);
    const contentBuffer = Buffer.from(data.base64Data, 'base64');
    this.validateFileSize(contentBuffer.length);
    const id = storedFileId(data.userId, data.idempotencyKey, contentBuffer);
    if (id !== undefined && (await this.filesRepository.findById(id, { metadataOnly: true }))) {
      this.logger.log(`storeImage: ${id} was stored by an earlier call`);
      return { fileId: id };
    }
    const file = await this.storeSiblingBytes(
      { userId: data.userId, filename: data.filename, mimeType: data.mimeType },
      contentBuffer,
      data.base64Data,
      // No job follows, so PENDING would be for ever. Text is read when the file is first used.
      {
        ingestionStatus: FileIngestionStatus.COMPLETED,
        extractedText: UNREAD_BINARY_TEXT_BY_MIME.get(data.mimeType) ?? null,
        retentionExpiresAt: this.earlierExpiry(data.expiresAt),
        ...(id === undefined ? {} : { id }),
      },
    );

    this.logger.log(
      `storeImage: stored ${file.id} (${String(contentBuffer.length)} bytes, security checks passed)`,
    );
    return { fileId: file.id };
  }

  /**
   * The tail the three "a sibling service made these bytes" routes share: scan, store on disk,
   * create the row, inside the whole-file budget like any upload (2026-11-30). No extraction here.
   */
  private storeSiblingBytes(
    file: SiblingStoredFile,
    buffer: Buffer,
    base64Data: string,
    extra: SiblingStoredExtra,
  ): Promise<FileRow> {
    return this.withinMemoryBudget('store image', buffer.length, async () => {
      await this.runSecurityChecks(file.filename, file.mimeType, buffer);
      const safeName = this.fileSecurityManager.getSanitizedFilename(file.filename);
      const storagePath = await writeStoredFile(uniqueStoredName(safeName), buffer);
      return this.createRow({
        userId: file.userId,
        filename: safeName,
        mimeType: file.mimeType,
        sizeBytes: buffer.length,
        storagePath,
        content: base64Data,
        retentionExpiresAt: this.computeRetentionExpiry(),
        ...extra,
      });
    });
  }

  /**
   * Stores audio a sibling service synthesised for its owner ("Read aloud",
   * multimodal batch 9). Same security pipeline as an upload, but stored
   * COMPLETED with the spoken text as its extracted text, and NO extraction or
   * transcription job: transcribing our own speech would charge the user for
   * text they already have. Downloads follow ordinary file ownership.
   */
  async storeGeneratedAudio(data: StoreGeneratedAudioDto): Promise<{ fileId: string }> {
    const buffer = Buffer.from(data.base64Data, 'base64');
    this.validateFileSize(buffer.length);
    const file = await this.storeSiblingBytes(
      { userId: data.userId, filename: data.filename, mimeType: data.mimeType },
      buffer,
      data.base64Data,
      this.siblingMediaExtra(data.provenance, data.transcript),
    );
    this.logger.log(
      `storeGeneratedAudio: stored ${file.id} (${data.mimeType}, ${String(buffer.length)} bytes)`,
    );
    return { fileId: file.id };
  }

  /**
   * ADR-137 — a clip image-service generated for its owner. Stored COMPLETED with
   * no extraction job (there is nothing to index), through the same size and
   * security checks as an upload. Downloads follow ordinary file ownership.
   */
  async storeGeneratedVideo(data: StoreGeneratedVideoDto): Promise<{ fileId: string }> {
    const buffer = Buffer.from(data.base64Data, 'base64');
    this.validateFileSize(buffer.length);
    const file = await this.storeSiblingBytes(
      { userId: data.userId, filename: data.filename, mimeType: data.mimeType },
      buffer,
      data.base64Data,
      this.siblingMediaExtra(data.provenance),
    );
    this.logger.log(
      `storeGeneratedVideo: stored ${file.id} (${data.mimeType}, ${String(buffer.length)} bytes)`,
    );
    return { fileId: file.id };
  }

  /**
   * No job follows either media route. Platform media also says it was not read: a video row without a
   * text is read, on the user's credit, the first time a message opens it (`healLegacyRowIfNeeded`).
   */
  private siblingMediaExtra(provenance?: FileProvenance, transcript?: string): SiblingStoredExtra {
    const unread = provenance?.origin === FileOrigin.PLATFORM ? LINK_STORED_ONLY_TEXT : null;
    return {
      ingestionStatus: FileIngestionStatus.COMPLETED,
      extractedText: transcript ?? unread,
      ...(provenance === undefined ? {} : { provenance }),
    };
  }

  /**
   * ADR-359 - the small copy of a picture from a cited web page. Scanned again like every stored byte
   * (rule 73), in no file list, with no extraction job, and gone at `expiresAt` or sooner.
   */
  async storeWebPicture(
    userId: string,
    filename: string,
    picture: Buffer,
    expiresAt: Date,
  ): Promise<{ fileId: string }> {
    const file = await this.storeSiblingBytes(
      { userId, filename, mimeType: WEB_PICTURE_MIME_TYPE },
      picture,
      picture.toString('base64'),
      {
        purpose: FilePurpose.WEB_PICTURE,
        ingestionStatus: FileIngestionStatus.COMPLETED,
        retentionExpiresAt: this.earlierExpiry(expiresAt),
      },
    );
    this.logger.log(`storeWebPicture: kept ${file.id} (${String(picture.length)} bytes)`);
    return { fileId: file.id };
  }

  /**
   * An archive the service packed itself out of files that already passed every scan (ADR-312). Nothing is
   * extracted from it here and no copy is kept in the row: it can be large and is only downloaded.
   */
  async storeArchiveOutput(data: {
    userId: string;
    filename: string;
    mimeType: string;
    stagedPath: string;
    sizeBytes: number;
    provenance?: FileProvenance;
  }): Promise<{ fileId: string; filename: string }> {
    const safeName = this.fileSecurityManager.getSanitizedFilename(data.filename);
    const storagePath = await copyIntoStorage(uniqueStoredName(safeName), data.stagedPath);
    const file = await this.createRow({
      userId: data.userId,
      filename: safeName,
      mimeType: data.mimeType,
      sizeBytes: data.sizeBytes,
      storagePath,
      content: null,
      retentionExpiresAt: this.computeRetentionExpiry(),
      ingestionStatus: FileIngestionStatus.COMPLETED,
      extractedText: null,
      ...(data.provenance === undefined ? {} : { provenance: data.provenance }),
    });
    this.logger.log(`storeArchiveOutput: stored ${file.id} (${String(data.sizeBytes)} bytes)`);
    return { fileId: file.id, filename: file.filename };
  }

  private validateOwnership(file: Pick<File, 'userId'>, userId: string): void {
    if (file.userId !== userId) {
      throw new BusinessException(
        'You do not have access to this file',
        'FORBIDDEN_FILE_ACCESS',
        HttpStatus.FORBIDDEN,
      );
    }
  }

  // Slice C foundation 3 — compute the retention expiry for a new upload.
  // Returns null when FILE_RETENTION_DAYS = 0 (retention disabled / keep forever),
  // otherwise returns a Date that is FILE_RETENTION_DAYS days in the future.
  /**
   * Copies a file into a permanent, share-owned duplicate.
   *
   * A public share must not hold a reference to the user's file. The retention
   * sweeper reaps by `retentionExpiresAt`, and the user may delete the original
   * at any time — either of which turns an already-indexed public page into a
   * 404. So the share gets its own row with **no expiry**, which the sweeper
   * skips, and deleting the share deletes the copy.
   *
   * The copy happens here rather than in chat-service so the bytes never leave
   * the service that owns storage: chat-service asks for a copy and receives an
   * id, not a base64 payload.
   *
   * Images only. A PDF on a public page is a different content-rights question
   * and does not get answered by accident here.
   *
   * See docs/13-adr/adr-075-public-share-assets.md.
   */
  async createPublishedCopy(
    sourceFileId: string,
    ownerUserId: string,
  ): Promise<PublishedCopyResult | null> {
    const source = await this.filesRepository.findById(sourceFileId);
    if (source?.userId !== ownerUserId) {
      this.logger.warn(`createPublishedCopy: ${sourceFileId} is missing or not the share owner's`);
      return null;
    }
    if (!PUBLISHABLE_COPY_MIME_TYPES.has(source.mimeType)) {
      this.logger.warn(
        `createPublishedCopy: refusing non-raster ${sourceFileId} (${source.mimeType})`,
      );
      return null;
    }
    if (source.sizeBytes > MAX_PUBLISHED_COPY_BYTES) {
      this.logger.warn(
        `createPublishedCopy: refusing oversized ${sourceFileId} (${String(source.sizeBytes)} bytes)`,
      );
      return null;
    }

    const provenance = provenanceToKeep(source.provenance);
    if (provenance?.origin === FileOrigin.PLATFORM) {
      this.logger.warn(`createPublishedCopy: refusing platform media ${sourceFileId}`);
      return null;
    }

    const buffer = readFile(source.storagePath);
    const storagePath = saveFile(uniqueStoredName(source.filename, 'share-'), buffer);
    const copy = await this.createRow({
      userId: source.userId,
      filename: source.filename,
      mimeType: source.mimeType,
      sizeBytes: buffer.length,
      storagePath,
      content: source.content,
      // No job follows a copy: PENDING (the column default) would be for ever.
      ingestionStatus: FileIngestionStatus.COMPLETED,
      // The whole point: no expiry, so the retention sweep never reaps it.
      retentionExpiresAt: null,
      ...(provenance === undefined ? {} : { provenance }),
    });

    this.logger.log(`createPublishedCopy: ${sourceFileId} -> ${copy.id} (no retention)`);
    return { fileId: copy.id, mimeType: copy.mimeType, byteSize: copy.sizeBytes };
  }

  /** Removes a share-owned copy through the same removal every other delete uses. */
  async deletePublishedCopy(fileId: string): Promise<void> {
    const file = await this.filesRepository.findById(fileId, { metadataOnly: true });
    if (!file) {
      this.logger.debug(`deletePublishedCopy: ${fileId} already gone`);
      return;
    }
    await this.fileRemovalManager.removeTree(file);
    this.logger.log(`deletePublishedCopy: removed ${fileId}`);
  }

  private computeRetentionExpiry(): Date | null {
    const days = AppConfig.get().FILE_RETENTION_DAYS;
    if (days === 0) {
      return null;
    }
    const millisPerDay = 24 * 60 * 60 * 1000;
    return new Date(Date.now() + days * millisPerDay);
  }

  /** The end time the maker of a file gave, unless the retention of every file comes first. */
  private earlierExpiry(asked: Date | undefined): Date | null {
    const planned = this.computeRetentionExpiry();
    return asked === undefined || (planned !== null && planned < asked) ? planned : asked;
  }

  /**
   * Text from bytes the caller already has, without keeping them.
   *
   * The coding agent reads a PDF that is already in the user's workspace.
   * Uploading it would put a copy of a repository file in their file list and
   * their storage, which is not what "read this file" means — so nothing here
   * is persisted, no row is written and no event is published.
   *
   * PDF, DOCX, XLSX, PPTX and RTF, and it says so rather than returning empty
   * text for a format it cannot read: an agent that gets "" cannot tell an empty
   * document from an unsupported one, and will try again.
   */
  async extractText(dto: ExtractTextDto): Promise<ExtractedTextResult> {
    const documentExtension = documentTextExtension(dto.filename);
    if (documentExtension === undefined && !dto.filename.toLowerCase().endsWith('.pdf')) {
      throw new BadRequestException('extract-text reads PDF, DOCX, XLSX, PPTX and RTF files only');
    }
    const buffer = Buffer.from(dto.contentBase64, 'base64');
    if (buffer.length === 0) {
      throw new BadRequestException('contentBase64 decoded to no bytes');
    }
    // ADR-262: scanned BEFORE any parser, and held inside the whole-file budget like every route that
    // holds a file. Nothing is stored, so the name is neutral (see byte-scan.constants.ts).
    const scanExtension = documentExtension ?? '.pdf';
    return this.withinMemoryBudget('extract-text', buffer.length, async () => {
      await this.runSecurityChecks(
        `${EXTRACT_TEXT_SCAN_NAME}${scanExtension}`,
        EXTRACT_TEXT_SCAN_MIME_BY_EXTENSION.get(scanExtension) ?? 'application/octet-stream',
        buffer,
      );
      if (documentExtension !== undefined) {
        const text = await extractTextFromDocument(documentExtension, buffer);
        this.logger.debug(`extractText: document ${String(text.length)} chars`);
        return { text, pages: [{ number: 1, text }], totalPages: 1, isScanned: false };
      }
      const extraction = await this.readPdfForCaller(buffer, dto.pages);
      this.logger.debug(
        `extractText: pdf ${String(extraction.pages.length)}/${String(extraction.totalPages)} pages, ${String(extraction.text.length)} chars`,
      );
      return {
        text: extraction.text,
        pages: extraction.pages.map((page) => ({ number: page.number, text: page.text })),
        totalPages: extraction.totalPages,
        // Per page, not on total length: see EXTRACT_TEXT_SCANNED_PAGE_MIN_CHARS.
        // The utility's own `isScanned` stays as it is, because the upload path
        // uses it to decide whether to run OCR on a whole document.
        isScanned:
          extraction.pages.length > 0 &&
          extraction.pages.every(
            (page) =>
              page.text.replaceAll(/\s+/gu, '').length < EXTRACT_TEXT_SCANNED_PAGE_MIN_CHARS,
          ),
      };
    });
  }

  /** The PDF read behind `extractText`: a locked or damaged document is the caller's 422. */
  private async readPdfForCaller(
    buffer: Buffer,
    pages: ExtractTextDto['pages'],
  ): Promise<PdfExtractionResult> {
    try {
      return await extractTextFromPdf(buffer, AppConfig.get().SCANNED_PDF_CHAR_THRESHOLD, pages);
    } catch (error: unknown) {
      if (isPdfPasswordError(error)) {
        throw new PdfPasswordProtectedError();
      }
      if (isDamagedPdfError(error)) {
        throw new PdfUnreadableError();
      }
      throw error;
    }
  }

  /**
   * ADR-262 — bytes another service holds, checked by the whole upload pipeline (name, magic bytes, archive
   * shape, ClamAV) and NOT stored: no file, no row, no event, no log of the name. Resolves `{ clean: true }`
   * for bytes that passed; a refusal is the upload's (422 with reason codes, 503 when the scanner is the
   * sole failing check).
   */
  async scanBytes(dto: ScanFileDto): Promise<ScanFileResult> {
    this.assertScanSize(dto);
    const buffer = Buffer.from(dto.contentBase64, 'base64');
    if (buffer.length === 0) {
      throw new BadRequestException('contentBase64 decoded to no bytes');
    }
    return this.withinMemoryBudget('scan', buffer.length, async () => {
      await this.runSecurityChecks(dto.filename, dto.mimeType, buffer);
      return { clean: true };
    });
  }

  /** Judged on the string, before it is decoded: a bigger body is refused with nothing parsed. */
  private assertScanSize(dto: ScanFileDto): void {
    if (dto.contentBase64.length > SCAN_ONLY_MAX_BASE64_LENGTH) {
      throw new BusinessException(
        `The file is larger than ${String(SCAN_ONLY_MAX_DECODED_BYTES)} bytes`,
        'SCAN_PAYLOAD_TOO_LARGE',
        HttpStatus.PAYLOAD_TOO_LARGE,
      );
    }
  }
}
