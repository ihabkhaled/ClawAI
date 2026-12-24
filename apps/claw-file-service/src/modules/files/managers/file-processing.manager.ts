import { type SttHintInput } from '../types/stt-accuracy.types';
import { forwardRef, Inject, Injectable, Logger } from '@nestjs/common';
import { RabbitMQService } from '@claw/shared-rabbitmq';
import {
  EventPattern,
  type FileChunkedPayload,
  type FileExtractionFailedPayload,
  type FileFailedPayload,
  type FileOcrCompletedPayload,
  type FileOcrFailedPayload,
  type FileOcrFailureStage,
  type FileOcrStartedPayload,
  FileIngestionStatus as SharedFileIngestionStatus,
} from '@claw/shared-types';
import { FileIngestionStatus } from '../../../generated/prisma';
import { readStoredFile } from '../../../common/utilities';
import { wholeFileMemoryBudget } from '../../../common/utilities/whole-file-memory-budget.utility';
import { extractTextFromPdf, renderPdfPages } from '../../../common/utilities/pdf-parser.utility';
import { extractTextFromImage } from '../../../common/utilities/ocr-parser.utility';
import {
  extractTextFromDocxBounded,
  extractTextFromOpenDocument,
  extractTextFromPptx,
  extractTextFromXlsx,
} from '../../../common/utilities/ooxml-parser.utility';
import { extractTextFromRtf } from '../../../common/utilities/rtf-parser.utility';
import { decodeText } from '../../../common/utilities/text-decode.utility';
import { AppConfig } from '../../../app/config/app.config';
import { FilesRepository } from '../repositories/files.repository';
import { FileChunksRepository } from '../repositories/file-chunks.repository';
import { type ChunkData, type FileRow } from '../types/files.types';
import {
  type OcrExtractionOptions,
  type OcrExtractionResult,
} from '../../../common/types/ocr.types';
import {
  MIME_TYPE_DOCX,
  MIME_TYPE_PDF,
  MIME_TYPE_PPTX,
  MIME_TYPE_XLSX,
  OPEN_DOCUMENT_MIME_TYPES,
  RTF_MIME_TYPES,
  SCANNED_PDF_OCR_MAX_PAGES,
  SCANNED_PDF_RENDER_SCALE,
  UNREAD_BINARY_TEXT_BY_MIME,
} from '../constants/file-processing.constants';
import { isArchiveMimeType } from '../../../common/utilities/archive-format.utility';
import { PdfExtractionFailureCode } from '../../../common/enums/pdf-extraction-failure-code.enum';
import {
  describeProcessingFailure,
  pdfFailure,
  stripNulCharacters,
} from '../utilities/pdf-extraction-failure.utility';
import { AUDIO_PLACEHOLDER_PREFIX } from '../constants/transcription.constants';
import { VIDEO_PLACEHOLDER_PREFIX } from '../constants/video-processing.constants';
import { ZipExpansionManager } from './zip-expansion.manager';
import { TranscriptionManager } from './transcription.manager';
import { VideoProcessingManager } from './video-processing.manager';

@Injectable()
export class FileProcessingManager {
  private readonly logger = new Logger(FileProcessingManager.name);

  constructor(
    private readonly filesRepository: FilesRepository,
    private readonly fileChunksRepository: FileChunksRepository,
    private readonly rabbitMQService: RabbitMQService,
    @Inject(forwardRef(() => ZipExpansionManager))
    private readonly zipExpansionManager: ZipExpansionManager,
  ) {}

  async processFile(file: FileRow, hints?: SttHintInput): Promise<void> {
    this.logger.log(`processFile: starting processing for file ${file.id} (${file.mimeType})`);

    if (isArchiveMimeType(file.mimeType)) {
      this.logger.debug(`processFile: routing fileId=${file.id} to ZipExpansionManager`);
      await this.zipExpansionManager.expandArchive(file);
      return;
    }

    await this.updateIngestionStatus(file.id, FileIngestionStatus.PROCESSING);

    try {
      // Holds the bytes, the text and the chunks of the whole file, so it waits for its place in
      // the memory budget: six 45 MB uploads extracting together peaked the service near 1.5 GB.
      const chunkCount = await wholeFileMemoryBudget.run(file.sizeBytes, () =>
        this.extractAndStore(file),
      );

      const chunkedPayload: FileChunkedPayload = {
        fileId: file.id,
        chunkCount,
        status: SharedFileIngestionStatus.COMPLETED,
        timestamp: new Date().toISOString(),
      };
      void this.rabbitMQService.publish(EventPattern.FILE_CHUNKED, chunkedPayload);

      this.logger.log(`File ${file.id} processed: ${String(chunkCount)} chunks created`);

      await this.requestTranscription(file, hints);
      await this.requestVideoProcessing(file, hints);
    } catch (error: unknown) {
      // A PDF that cannot be kept ends with a code, never a database or library message, and with no chunks.
      const isPdf = file.mimeType === MIME_TYPE_PDF;
      const errorMessage = describeProcessingFailure(error, isPdf);
      this.logger.error(`File ${file.id} processing failed: ${errorMessage}`);
      if (isPdf) await this.removeChunksQuietly(file.id);
      // The reason is stored, not just the status. Chat-service reads it so the
      // user is told "this PDF is password protected" rather than the useless
      // "content not extractable".
      await this.filesRepository.saveExtractionResult(file.id, {
        extractedText: null,
        extractionError: errorMessage,
        status: FileIngestionStatus.FAILED,
      });
      this.publishExtractionFailure(file, errorMessage);
    }
  }

  /**
   * The memory-heavy part of `processFile`: reads the stored file, extracts and chunks its text and
   * writes both. Returns the chunk count. The bytes are read without blocking and are not kept in
   * this frame: once the text exists they are garbage while the chunks and the text are written
   * (2026-11-29).
   */
  private async extractAndStore(file: FileRow): Promise<number> {
    const textContent = await this.extractText(
      await readStoredFile(file.storagePath),
      file,
      file.storagePath,
    );
    const chunks = this.splitIntoChunks(textContent, file.mimeType, file.id);

    await this.fileChunksRepository.createMany(chunks);
    // The text is persisted on the row as well as chunked. Chunks serve
    // retrieval and are lossy as a reconstruction of the document; the column
    // is what gets attached to a chat turn verbatim.
    await this.filesRepository.saveExtractionResult(file.id, {
      extractedText: textContent,
      extractionError: null,
      status: FileIngestionStatus.COMPLETED,
    });
    return chunks.length;
  }

  /** Best effort: the failed row must still be written even when the cleanup itself fails. */
  private async removeChunksQuietly(fileId: string): Promise<void> {
    try {
      await this.fileChunksRepository.deleteByFileId(fileId);
    } catch (error: unknown) {
      this.logger.warn(
        `removeChunksQuietly: fileId=${fileId} chunks not removed — ${error instanceof Error ? error.name : 'error'}`,
      );
    }
  }

  async updateIngestionStatus(fileId: string, status: FileIngestionStatus): Promise<void> {
    this.logger.debug(`updateIngestionStatus: fileId=${fileId}, status=${status}`);
    await this.filesRepository.updateIngestionStatus(fileId, status);
  }

  private async extractText(buffer: Buffer, file: FileRow, storagePath: string): Promise<string> {
    const { mimeType, filename } = file;

    if (mimeType === MIME_TYPE_PDF) {
      return this.extractPdfText(buffer, file, storagePath);
    }

    if (mimeType === MIME_TYPE_DOCX) {
      this.logger.debug('extractText: parsing DOCX');
      return extractTextFromDocxBounded(storagePath);
    }

    // XLSX and PPTX are ZIP containers. Decoding one as UTF-8 yields deflate
    // noise, which is what this branch used to hand the models for a workbook.
    if (mimeType === MIME_TYPE_XLSX) {
      this.logger.debug('extractText: parsing XLSX');
      return extractTextFromXlsx(storagePath);
    }

    if (mimeType === MIME_TYPE_PPTX) {
      this.logger.debug('extractText: parsing PPTX');
      return extractTextFromPptx(storagePath);
    }

    if (OPEN_DOCUMENT_MIME_TYPES.has(mimeType)) {
      this.logger.debug('extractText: parsing an OpenDocument file');
      return extractTextFromOpenDocument(storagePath);
    }

    const unreadText = UNREAD_BINARY_TEXT_BY_MIME.get(mimeType);
    if (unreadText !== undefined) {
      return unreadText;
    }

    if (
      (RTF_MIME_TYPES as readonly string[]).includes(mimeType) ||
      filename.toLowerCase().endsWith('.rtf')
    ) {
      this.logger.debug('extractText: stripping RTF control words');
      return extractTextFromRtf(buffer);
    }

    if (mimeType.startsWith('image/')) {
      return this.extractImageText(file, storagePath);
    }

    // Batch 7 — the same shape as audio: the placeholder makes the row
    // coherent the moment it reaches COMPLETED, and `requestVideoProcessing`
    // queues the probe / transcript AFTER the write, so a fast job can never
    // be overwritten by the placeholder that requested it.
    if (mimeType.startsWith('video/')) {
      this.logger.debug('extractText: video — preserving binary payload');
      return `${VIDEO_PLACEHOLDER_PREFIX}${filename}]`;
    }

    // B6a — audio is stored, never decoded. UTF-8 decoding an MP3 produces
    // garbage that a model would read as content.
    //
    // B6b — the placeholder is still what this returns, and that is deliberate:
    // the row must be coherent the moment it reaches COMPLETED, before any
    // transcript exists. `requestTranscription` queues the real work AFTER the
    // row is written; queueing it from here would race the write and let a fast
    // transcript be overwritten by the placeholder that requested it.
    if (mimeType.startsWith('audio/')) {
      this.logger.debug('extractText: audio — preserving binary payload');
      return `${AUDIO_PLACEHOLDER_PREFIX}${filename}]`;
    }

    this.logger.debug(`extractText: text file (${mimeType}) — decode`);
    return decodeText(buffer);
  }

  // Slice D backend 3 — PDF extraction with OCR fallback for scanned PDFs.
  // The pdf-parser utility returns { text, isScanned } where isScanned means
  // the text layer is too short to be real content. When OCR is enabled we
  // route the same file through tesseract; otherwise we keep the original
  // (possibly empty) text so existing behaviour is preserved.
  //
  // tesseract.js/leptonica in this build has no PDF codec ("Pdf reading is not
  // supported"), so a scanned PDF is drawn page by page into PNGs first
  // (renderPdfPages) and each page goes through the same OCR an image does.
  private async extractPdfText(
    buffer: Buffer,
    file: FileRow,
    storagePath: string,
  ): Promise<string> {
    if (buffer.length === 0) {
      throw pdfFailure(PdfExtractionFailureCode.EMPTY);
    }
    const cfg = AppConfig.get();
    const { text, isScanned } = await extractTextFromPdf(buffer, cfg.SCANNED_PDF_CHAR_THRESHOLD);
    this.logger.debug(
      `extractPdfText: fileId=${file.id} chars=${String(text.length)} isScanned=${String(isScanned)} ocrEnabled=${String(cfg.OCR_ENABLED)}`,
    );
    // PostgreSQL refuses a NUL in text, and a PDF text layer can carry one.
    return stripNulCharacters(
      !isScanned || !cfg.OCR_ENABLED
        ? text
        : await this.runOcrFallback(file, storagePath, true, buffer),
    );
  }

  // Slice D backend 3 — Image OCR branch.
  // Off by default (OCR_ENABLED=false → returns the legacy placeholder so
  // image attachments still appear in chunks the way they did pre-Slice D).
  private async extractImageText(file: FileRow, storagePath: string): Promise<string> {
    const cfg = AppConfig.get();
    if (!cfg.OCR_ENABLED) {
      this.logger.debug(`extractImageText: OCR disabled — fileId=${file.id} placeholder only`);
      return `[Image file: ${file.filename}]`;
    }
    return this.runOcrFallback(file, storagePath, false);
  }

  // Single OCR entry-point: publishes FILE_OCR_STARTED → FILE_OCR_COMPLETED
  // (or FILE_OCR_FAILED on error). Returns the OCR text on success; on
  // failure returns a safe placeholder so chunking still emits a row.
  private async runOcrFallback(
    file: FileRow,
    storagePath: string,
    isScannedPdf: boolean,
    pdfBuffer?: Buffer,
  ): Promise<string> {
    const cfg = AppConfig.get();
    const startedPayload: FileOcrStartedPayload = {
      fileId: file.id,
      userId: file.userId,
      mimeType: file.mimeType,
      isImageFile: file.mimeType.startsWith('image/'),
      isScannedPdf,
      timestamp: new Date().toISOString(),
    };
    void this.rabbitMQService.publish(EventPattern.FILE_OCR_STARTED, startedPayload);

    try {
      const ocrOptions = {
        language: cfg.OCR_LANGUAGE,
        timeoutMs: cfg.OCR_TIMEOUT_MS,
        confidenceMin: cfg.OCR_CONFIDENCE_MIN,
        workerThreads: cfg.OCR_WORKER_THREADS,
      };
      const result =
        isScannedPdf && pdfBuffer !== undefined
          ? await this.ocrPdfPages(pdfBuffer, ocrOptions)
          : await extractTextFromImage(storagePath, file.mimeType, ocrOptions);
      const completedPayload: FileOcrCompletedPayload = {
        fileId: file.id,
        userId: file.userId,
        extractedTextLength: result.text.length,
        confidence: result.confidence,
        durationMs: result.durationMs,
        timestamp: new Date().toISOString(),
      };
      void this.rabbitMQService.publish(EventPattern.FILE_OCR_COMPLETED, completedPayload);
      this.logger.log(
        `runOcrFallback: fileId=${file.id} chars=${String(result.text.length)} confidence=${result.confidence.toFixed(2)}`,
      );
      return result.text.length > 0 ? result.text : `[Image file: ${file.filename}]`;
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'OCR failed';
      const stage: FileOcrFailureStage = errorMessage.toLowerCase().includes('timed out')
        ? 'TIMEOUT'
        : 'PROCESSING';
      const failedPayload: FileOcrFailedPayload = {
        fileId: file.id,
        userId: file.userId,
        errorMessage,
        failureStage: stage,
        timestamp: new Date().toISOString(),
      };
      void this.rabbitMQService.publish(EventPattern.FILE_OCR_FAILED, failedPayload);
      this.logger.error(`runOcrFallback: fileId=${file.id} stage=${stage} — ${errorMessage}`);
      return `[Image file: ${file.filename}]`;
    }
  }

  // Scanned PDF: draw the first pages, OCR each, join with page markers.
  // Throws when no page could be drawn so the caller reports an OCR failure
  // (and the placeholder) instead of a silently empty document.
  private async ocrPdfPages(
    pdfBuffer: Buffer,
    options: OcrExtractionOptions,
  ): Promise<OcrExtractionResult> {
    const start = Date.now();
    const pages = await renderPdfPages(
      pdfBuffer,
      SCANNED_PDF_OCR_MAX_PAGES,
      SCANNED_PDF_RENDER_SCALE,
    );
    if (pages.length === 0) {
      throw new Error('No page of the scanned PDF could be rendered for OCR');
    }
    const texts: string[] = [];
    let confidenceTotal = 0;
    for (const [index, page] of pages.entries()) {
      const pageResult = await extractTextFromImage(page, 'image/png', options);
      confidenceTotal += pageResult.confidence;
      const text = pageResult.text.trim();
      if (text.length > 0) {
        texts.push(`-- Page ${String(index + 1)} --\n${text}`);
      }
    }
    return {
      text: texts.join('\n\n'),
      confidence: confidenceTotal / pages.length,
      durationMs: Date.now() - start,
    };
  }

  // B6b — queue the transcription job for an audio upload.
  //
  // publishConfirmed, not publish: this is the only thing that will ever turn
  // the placeholder into real text, and a fire-and-forget publish that lands in
  // a closed channel loses it with no trace. A broker outage must surface as a
  // recorded extractionError, not as a file that is quietly never transcribed.
  private async requestTranscription(file: FileRow, hints?: SttHintInput): Promise<void> {
    if (!file.mimeType.startsWith('audio/')) {
      return;
    }
    const payload = TranscriptionManager.buildRequest(file, hints);
    try {
      await this.rabbitMQService.publishConfirmed(EventPattern.FILE_TRANSCRIBE_REQUESTED, payload);
      this.logger.log(`requestTranscription: queued transcription for fileId=${file.id}`);
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'broker unavailable';
      this.logger.error(`requestTranscription: fileId=${file.id} not queued — ${message}`);
      await this.filesRepository.saveExtractionResult(file.id, {
        extractedText: `${AUDIO_PLACEHOLDER_PREFIX}${file.filename}]`,
        extractionError: `Audio transcription could not be queued: ${message}`,
        status: FileIngestionStatus.COMPLETED,
      });
    }
  }

  /**
   * Batch 7 — queue the video job (probe, thumbnail, plan limit, audio-track
   * transcription). Public because `FilesService` also calls it to heal a
   * video row that has carried its placeholder for too long (a row from
   * before batch 7, or a job lost to a restart) — on use, never in bulk.
   *
   * publishConfirmed for the reason `requestTranscription` gives: this is the
   * only thing that will ever replace the placeholder, so a broker outage is
   * recorded on the row instead of being lost.
   */
  async requestVideoProcessing(file: FileRow, hints?: SttHintInput): Promise<void> {
    if (!file.mimeType.startsWith('video/')) {
      return;
    }
    const payload = VideoProcessingManager.buildRequest(file, hints);
    try {
      await this.rabbitMQService.publishConfirmed(
        EventPattern.FILE_VIDEO_PROCESS_REQUESTED,
        payload,
      );
      this.logger.log(`requestVideoProcessing: queued video processing for fileId=${file.id}`);
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'broker unavailable';
      this.logger.error(`requestVideoProcessing: fileId=${file.id} not queued — ${message}`);
      await this.filesRepository.saveExtractionResult(file.id, {
        extractedText: `${VIDEO_PLACEHOLDER_PREFIX}${file.filename}]`,
        extractionError: `Video processing could not be queued: ${message}`,
        status: FileIngestionStatus.COMPLETED,
      });
    }
  }

  // Slice D backend 3 — extraction failure publisher.
  // Emits BOTH the new FILE_EXTRACTION_FAILED (more specific) and the legacy
  // FILE_FAILED (deprecated, kept for one cycle for backward compat).
  private publishExtractionFailure(file: FileRow, errorMessage: string): void {
    const extractionPayload: FileExtractionFailedPayload = {
      fileId: file.id,
      userId: file.userId,
      filename: file.filename,
      errorMessage,
      failureStage: 'PARSE',
      timestamp: new Date().toISOString(),
    };
    void this.rabbitMQService.publish(EventPattern.FILE_EXTRACTION_FAILED, extractionPayload);

    const legacyPayload: FileFailedPayload = {
      fileId: file.id,
      userId: file.userId,
      filename: file.filename,
      errorMessage,
      failureStage: 'EXTRACTION',
      timestamp: new Date().toISOString(),
    };
    void this.rabbitMQService.publish(EventPattern.FILE_FAILED, legacyPayload);
  }

  private splitIntoChunks(content: string, mimeType: string, fileId: string): ChunkData[] {
    const rawChunks = this.splitByType(content, mimeType);

    const chunks = rawChunks
      .filter((chunk) => chunk.trim().length > 0)
      .map((chunk, index) => ({
        fileId,
        chunkIndex: index,
        content: chunk.trim(),
      }));

    this.logger.debug(
      `splitIntoChunks: fileId=${fileId}, mimeType=${mimeType}, rawChunks=${String(rawChunks.length)}, finalChunks=${String(chunks.length)}`,
    );
    return chunks;
  }

  private splitByType(content: string, mimeType: string): string[] {
    if (mimeType === 'application/json') {
      return this.splitJson(content);
    }
    if (mimeType === 'text/csv' || mimeType === 'text/tab-separated-values') {
      return this.splitCsv(content);
    }
    return mimeType === 'text/markdown' ? this.splitMarkdown(content) : this.splitText(content);
  }

  private splitText(content: string): string[] {
    const paragraphs = content.split(/\n\s*\n/);
    return paragraphs.length > 0 ? paragraphs : [content];
  }

  private splitJson(content: string): string[] {
    try {
      const parsed = JSON.parse(content) as unknown;
      if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
        return Object.entries(parsed as Record<string, unknown>).map(([key, value]) =>
          JSON.stringify({ [key]: value }, null, 2),
        );
      }
      return Array.isArray(parsed)
        ? parsed.map((item) => JSON.stringify(item, null, 2))
        : [content];
    } catch {
      return [content];
    }
  }

  private splitCsv(content: string): string[] {
    const lines = content.split('\n');
    if (lines.length <= 1) {
      return [content];
    }
    const header = lines[0];
    const dataLines = lines.slice(1).filter((line) => line.trim().length > 0);
    const chunkSize = 50;
    const chunks: string[] = [];

    for (let i = 0; i < dataLines.length; i += chunkSize) {
      const chunk = [header, ...dataLines.slice(i, i + chunkSize)].join('\n');
      chunks.push(chunk);
    }

    return chunks.length > 0 ? chunks : [content];
  }

  private splitMarkdown(content: string): string[] {
    const sections = content.split(/(?=^#{1,3}\s)/m);
    return sections.length > 0 ? sections : [content];
  }
}
