import * as fsp from 'node:fs/promises';
import { join } from 'node:path';

import { Inject, Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import { CachedSettingsReader } from '@claw/shared-settings';
import { ENTITLEMENTS_ADAPTER, type EntitlementsAdapter } from '@claw/shared-entitlements';
import {
  type DeliverFileResponse,
  LinkFileFormat,
  LinkFileResultCode,
  Permission,
} from '@claw/shared-types';
import {
  type BoundedMarkdown,
  createScratchDirectory,
  escapeMarkdown,
  sweepScratchDirectories,
} from '@claw/shared-utilities';

import {
  DOCUMENT_SCRATCH_PREFIX,
  LINK_ZIP_SCRATCH_PREFIX,
} from '../../../common/constants/scratch-prefix.constants';
import { ArchiveFormat } from '../../../common/enums/archive-format.enum';
import { FileSlotMiss } from '../../../common/enums/file-slot-miss.enum';
import { LinkFileStep } from '../../../common/enums/link-file-step.enum';
import { LinkSourceKind } from '../../../common/enums/link-source-kind.enum';
import {
  documentTextExtension,
  extractSheetsFromDocument,
  extractTextFromDocument,
} from '../../../common/utilities/document-text.utility';
import { detectMimeTypeFromBytes } from '../../../common/utilities/file-type-detection.utility';
import { convertImage, imageSize } from '../../../common/utilities/image-normalization.utility';
import { downloadLink } from '../../../common/utilities/link-download.utility';
import { extractTextFromPdf } from '../../../common/utilities/pdf-parser.utility';
import { readablePage } from '../../../common/utilities/readable-page.utility';
import { createSevenZipArchive } from '../../../common/utilities/seven-zip.utility';
import { decodeText } from '../../../common/utilities/text-decode.utility';
import type { TableLimits } from '../../../common/types/sheet-rows.types';
import type { ImageLimits, ImageSize } from '../types/image-normalization.types';
import { fileSettingsRegistry } from '../../tunable-settings/settings/file.settings';
import {
  LINK_FORMAT_MIME,
  LINK_MAX_URL_CHARS,
  LINK_REAL_TEXT,
  PIXELS_PER_MEGAPIXEL,
} from '../constants/link-file.constants';
import { BYTES_PER_MEGABYTE } from '../constants/zip-expansion.constants';
import { linkProvenance } from '../utilities/file-provenance.utility';
import { ALLOWED_MIME_TYPES, MAX_FILE_SIZE } from '../types/files.types';
import type { DeliverFileDto } from '../dto/deliver-file.dto';
import { deliveredLinkFileSchema } from '../dto/file-slot.dto';
import { FileSlotManager } from '../managers/file-slot.manager';
import type { LinkSource, LinkSourceOutcome, ReadablePage } from '../types/link-file.types';
import {
  delivered,
  failureCode,
  imageTarget,
  linkFileName,
  nameWithMime,
  planLinkFile,
  sourceKind,
  sourceMimeType,
} from '../utilities/link-file.utility';
import { sheetsMarkdown, sourceMarkdown } from '../utilities/link-markdown.utility';
import { fitsTableLimits } from '../utilities/markdown-tables.utility';
import { FilesService } from './files.service';

/**
 * Hands back the real bytes behind a link, or an owned file, in the asked format (ADR-315). The
 * order is fixed (rule 73): fetch or read, detect the type from the bytes, scan, and only then
 * parse, convert or store. Every failure is a typed code; nothing is ever made up in its place.
 */
@Injectable()
export class LinkFileService implements OnModuleInit {
  private readonly logger = new Logger(LinkFileService.name);

  constructor(
    private readonly files: FilesService,
    private readonly settings: CachedSettingsReader,
    @Inject(ENTITLEMENTS_ADAPTER) private readonly entitlements: EntitlementsAdapter,
    private readonly slots: FileSlotManager,
  ) {}

  /** A crash skips the cleanup of a zip or a document read; the restarted process does it before its first one. */
  async onModuleInit(): Promise<void> {
    const swept =
      (await sweepScratchDirectories(LINK_ZIP_SCRATCH_PREFIX)) +
      (await sweepScratchDirectories(DOCUMENT_SCRATCH_PREFIX));
    if (swept > 0) {
      this.logger.warn(`onModuleInit: removed ${String(swept)} folder(s) a crash left behind`);
    }
  }

  /** `signal` aborts when the caller hung up. */
  async deliver(request: DeliverFileDto, signal?: AbortSignal): Promise<DeliverFileResponse> {
    const barred = await this.barred(request);
    if (barred !== null) {
      return this.refusal(barred, '');
    }
    const loaded =
      request.url === undefined
        ? await this.fromStoredFile(request.fileId ?? '', request.userId)
        : await this.fromLink(request.url);
    if (!loaded.ok) {
      return this.refusal(loaded.code, '', loaded.httpStatus);
    }
    const { source } = loaded;
    try {
      await this.files.scanBeforeUse(source.filename, source.mimeType, source.buffer);
      const result = await this.produce(request, source, signal);
      this.logger.log(
        `deliver: user=${request.userId} from=${source.fileId === undefined ? 'link' : 'file'} mime=${source.mimeType} format=${request.format} result=${result.code}`,
      );
      return result;
    } catch (error: unknown) {
      return this.refusal(failureCode(error), source.filename, undefined, source.mimeType);
    }
  }

  /** Refused before anything is read: no file permission, or a link too long to follow. */
  private async barred(request: DeliverFileDto): Promise<LinkFileResultCode | null> {
    try {
      const granted = await this.entitlements.getEntitlements(request.userId, {
        enforceTrial: false,
      });
      if (!granted.isAdmin && !granted.permissions.includes(Permission.FILES_USE)) {
        return LinkFileResultCode.NOT_ALLOWED;
      }
    } catch {
      this.logger.warn('barred: permissions could not be read, refusing');
      return LinkFileResultCode.FAILED;
    }
    return (request.url?.length ?? 0) > LINK_MAX_URL_CHARS ? LinkFileResultCode.URL_TOO_LONG : null;
  }

  private async fromLink(url: string): Promise<LinkSourceOutcome> {
    const download = await downloadLink(url, {
      maxBytes: this.maxBytes(),
      timeoutMs: this.settings.get(fileSettingsRegistry.settings.linkDownloadTimeoutMs),
    });
    if (!download.ok) {
      this.logger.warn(`fromLink: the link was not read — ${download.code}`);
      return download;
    }
    const detected = await detectMimeTypeFromBytes(download.buffer);
    const named = download.dispositionName || new URL(download.finalUrl).pathname;
    const mimeType = sourceMimeType(download.buffer, detected, download.contentType, named);
    if (!(ALLOWED_MIME_TYPES as readonly string[]).includes(mimeType)) {
      return { ok: false, code: LinkFileResultCode.UNSUPPORTED_TYPE };
    }
    const filename = linkFileName(download.dispositionName, download.finalUrl, mimeType);
    const provenance = linkProvenance(download.finalUrl);
    return { ok: true, source: { filename, mimeType, buffer: download.buffer, provenance } };
  }

  private async fromStoredFile(fileId: string, userId: string): Promise<LinkSourceOutcome> {
    const file = await this.files.readOwnedFile(fileId, userId, this.maxBytes());
    if (file === null) {
      return { ok: false, code: LinkFileResultCode.FILE_NOT_FOUND };
    }
    if (file.buffer === null) {
      return { ok: false, code: LinkFileResultCode.TOO_LARGE };
    }
    const { filename, mimeType, buffer, provenance } = file;
    return { ok: true, source: { filename, mimeType, buffer, fileId, provenance } };
  }

  private async produce(
    request: DeliverFileDto,
    source: LinkSource,
    signal: AbortSignal | undefined,
  ): Promise<DeliverFileResponse> {
    const { format, userId } = request;
    const counted = async (
      make: () => Promise<DeliverFileResponse>,
    ): Promise<DeliverFileResponse> => this.underSlot(request, source, signal, make);
    switch (planLinkFile(source.mimeType, format, request.resize !== undefined)) {
      case LinkFileStep.KEEP:
        return this.keep(userId, source);
      case LinkFileStep.IMAGE:
        return counted(() => this.asImage(request, source, signal));
      case LinkFileStep.TEXT:
        return counted(() => this.asText(userId, source, format, signal));
      case LinkFileStep.RENDER:
        return this.forRenderer(source, format, signal);
      case LinkFileStep.ZIP:
        return counted(() => this.asZip(userId, source));
      case LinkFileStep.NONE:
        return this.refusal(
          request.resize === undefined
            ? LinkFileResultCode.UNSUPPORTED_CONVERSION
            : LinkFileResultCode.CANNOT_RESIZE,
          source.filename,
          undefined,
          source.mimeType,
        );
    }
  }

  /**
   * A file made here takes one daily slot. The bytes as they are take none, and neither does text for the renderer:
   * the caller holds that file's slot.
   */
  private async underSlot(
    { reservation, userId }: DeliverFileDto,
    source: LinkSource,
    signal: AbortSignal | undefined,
    make: () => Promise<DeliverFileResponse>,
  ): Promise<DeliverFileResponse> {
    const { filename, mimeType } = source;
    const outcome = await this.slots.run<DeliverFileResponse>({
      userId,
      reservation,
      make: async () => {
        try {
          return await make();
        } catch (error: unknown) {
          // Every reader of web pages was taken: the page was not read at all.
          if (failureCode(error) !== LinkFileResultCode.BUSY) {
            throw error;
          }
          return this.refusal(LinkFileResultCode.BUSY, filename, undefined, mimeType);
        }
      },
      signal,
      isDelivered: (result) => result.code === LinkFileResultCode.DELIVERED,
      isTurnedAway: (result) => result.code === LinkFileResultCode.BUSY,
      answerSchema: deliveredLinkFileSchema,
    });
    if ('value' in outcome) {
      return outcome.value;
    }
    const isGone = 'miss' in outcome && outcome.miss === FileSlotMiss.GONE;
    const code = isGone ? LinkFileResultCode.FAILED : LinkFileResultCode.BUSY;
    const refused = this.refusal(code, filename, undefined, mimeType);
    return 'planLimit' in outcome ? { ...refused, planLimit: outcome.planLimit } : refused;
  }

  private async keep(userId: string, source: LinkSource): Promise<DeliverFileResponse> {
    return source.fileId !== undefined
      ? delivered(source, source.fileId, source.filename, source.mimeType, source.buffer)
      : this.store(userId, source, source.filename, source.mimeType, source.buffer);
  }

  private async asImage(
    { format, resize, userId }: DeliverFileDto,
    source: LinkSource,
    signal: AbortSignal | undefined,
  ): Promise<DeliverFileResponse> {
    const target = imageTarget(format, source.mimeType);
    const size = resize === undefined ? undefined : this.sizeOf(resize);
    const limits = { ...this.imageLimits(), signal };
    const bytes = await convertImage(source.buffer, source.mimeType, target.format, limits, size);
    const name = nameWithMime(source.filename, target.mimeType);
    const stored = await this.store(userId, source, name, target.mimeType, bytes);
    return size === undefined || stored.output === undefined
      ? stored
      : { ...stored, output: { ...stored.output, ...(await imageSize(bytes)) } };
  }

  private imageLimits(): ImageLimits {
    const { linkMaxImageSidePx, linkMaxImageMegapixels, linkImageTimeoutSeconds } =
      fileSettingsRegistry.settings;
    return {
      maxSidePx: this.settings.get(linkMaxImageSidePx),
      maxPixels: this.settings.get(linkMaxImageMegapixels) * PIXELS_PER_MEGAPIXEL,
      timeoutSeconds: this.settings.get(linkImageTimeoutSeconds),
    };
  }

  private sizeOf(resize: NonNullable<DeliverFileDto['resize']>): ImageSize {
    const { width, height } = resize;
    return width === undefined && height === undefined
      ? { scalePercent: this.settings.get(fileSettingsRegistry.settings.linkSmallerScalePercent) }
      : { width, height };
  }

  private async asText(
    userId: string,
    source: LinkSource,
    format: LinkFileFormat,
    signal: AbortSignal | undefined,
  ): Promise<DeliverFileResponse> {
    const page = await this.readText(source, signal);
    if (page === null) {
      return this.unreadable(source);
    }
    const mimeType = LINK_FORMAT_MIME.get(format) ?? 'text/plain';
    const bytes = Buffer.from(page.markdown, 'utf8');
    return this.store(userId, source, nameWithMime(source.filename, mimeType), mimeType, bytes);
  }

  private async forRenderer(
    source: LinkSource,
    format: LinkFileFormat,
    signal: AbortSignal | undefined,
  ): Promise<DeliverFileResponse> {
    const page = await this.readText(source, signal);
    if (page === null) {
      return this.unreadable(source);
    }
    const limits = this.tableLimits(format);
    const body = await this.renderBody(source, page, limits);
    if (body.markdown === '') {
      const code = body.cut ? LinkFileResultCode.TABLE_TOO_LARGE : LinkFileResultCode.UNREADABLE;
      return this.refusal(code, source.filename, undefined, source.mimeType);
    }
    const isTable = format === LinkFileFormat.XLSX;
    const content = isTable ? body.markdown : `# ${escapeMarkdown(page.title)}\n\n${body.markdown}`;
    return {
      code: LinkFileResultCode.RENDER_NEEDED,
      sourceName: source.filename,
      sourceMimeType: source.mimeType,
      render: {
        title: page.title,
        markdown: this.cutAtLine(content, limits.maxChars),
        truncated: body.cut || content.length > limits.maxChars,
      },
    };
  }

  /** What the renderer is given: the source's words with their layout kept. */
  private async renderBody(
    source: LinkSource,
    page: ReadablePage,
    limits: TableLimits,
  ): Promise<BoundedMarkdown> {
    const kind = sourceKind(source.mimeType);
    // Markdown handed over as it is may hold tables of its own, which the renderer pads.
    if (kind === LinkSourceKind.HTML || source.mimeType === 'text/markdown') {
      const fits = fitsTableLimits(page.markdown, limits);
      if (!fits) {
        return { markdown: '', cut: true };
      }
    }
    if (kind === LinkSourceKind.HTML) {
      return { markdown: page.markdown, cut: false };
    }
    if (kind === LinkSourceKind.DOCUMENT && documentTextExtension(source.filename) === '.xlsx') {
      const read = await extractSheetsFromDocument(source.buffer, limits);
      const built = sheetsMarkdown(read.sheets, limits.maxChars);
      return { markdown: built.markdown, cut: read.cut || built.cut };
    }
    return sourceMarkdown(source.mimeType, source.filename, page.markdown, limits);
  }

  /** A page-based document costs far more memory per table cell than a workbook does. */
  private tableLimits(format: LinkFileFormat): TableLimits {
    const {
      linkMaxTableColumns,
      linkMaxTableCells,
      linkMaxDocumentTableCells,
      linkMaxRenderChars,
    } = fileSettingsRegistry.settings;
    const cells = format === LinkFileFormat.XLSX ? linkMaxTableCells : linkMaxDocumentTableCells;
    return {
      maxColumns: this.settings.get(linkMaxTableColumns),
      maxCells: this.settings.get(cells),
      maxChars: this.settings.get(linkMaxRenderChars),
    };
  }

  private cutAtLine(content: string, maxChars: number): string {
    if (content.length <= maxChars) {
      return content;
    }
    const line = content.lastIndexOf('\n', maxChars);
    return content.slice(0, line > 0 ? line : maxChars);
  }

  /** The source's own words. Null when it has none (a scanned PDF, an empty page). */
  private async readText(
    source: LinkSource,
    signal: AbortSignal | undefined,
  ): Promise<ReadablePage | null> {
    const title = source.filename.replace(/\.[\p{L}\p{N}]{1,8}$/u, '');
    const kind = sourceKind(source.mimeType);
    if (kind === LinkSourceKind.HTML) {
      const page = await readablePage(
        source.buffer.toString('utf8'),
        this.settings.get(fileSettingsRegistry.settings.linkPageReadTimeoutMs),
        signal,
      );
      return page === null ? null : { title: page.title || title, markdown: page.markdown };
    }
    let markdown = '';
    if (kind === LinkSourceKind.TEXT) {
      markdown = decodeText(source.buffer);
    } else if (kind === LinkSourceKind.PDF) {
      markdown = (await extractTextFromPdf(source.buffer)).text;
    } else if (kind === LinkSourceKind.DOCUMENT) {
      const extension = documentTextExtension(source.filename);
      markdown =
        extension === undefined ? '' : await extractTextFromDocument(extension, source.buffer);
    }
    return LINK_REAL_TEXT.test(markdown) ? { title, markdown: markdown.trim() } : null;
  }

  private async asZip(userId: string, source: LinkSource): Promise<DeliverFileResponse> {
    const directory = await createScratchDirectory(LINK_ZIP_SCRATCH_PREFIX);
    try {
      const sourceDir = join(directory, 'in');
      const outDir = join(directory, 'out');
      await fsp.mkdir(sourceDir);
      await fsp.mkdir(outDir);
      await fsp.writeFile(join(sourceDir, source.filename), source.buffer, { mode: 0o600 });
      const outName = 'packed.zip';
      const outcome = await createSevenZipArchive({
        sourceDir,
        outDir,
        outName,
        format: ArchiveFormat.ZIP,
        zipCrypto: false,
      });
      if (outcome.exitCode !== 0) {
        return this.refusal(LinkFileResultCode.FAILED, source.filename);
      }
      const bytes = await fsp.readFile(join(outDir, outName));
      const base = source.filename.replace(/\.[\p{L}\p{N}]{1,8}$/u, '');
      return await this.store(userId, source, `${base}.zip`, 'application/zip', bytes);
    } finally {
      await fsp.rm(directory, { recursive: true, force: true });
    }
  }

  private async store(
    userId: string,
    source: LinkSource,
    filename: string,
    mimeType: string,
    buffer: Buffer,
  ): Promise<DeliverFileResponse> {
    if (buffer.length > MAX_FILE_SIZE) {
      return this.refusal(LinkFileResultCode.OUTPUT_TOO_LARGE, source.filename);
    }
    const row = await this.files.createInternalFile(
      {
        userId,
        filename,
        mimeType,
        contentBase64: buffer.toString('base64'),
        ...(source.provenance === undefined ? {} : { provenance: source.provenance }),
      },
      { handBack: true },
    );
    return delivered(source, row.id, row.filename, row.mimeType, buffer, row.sizeBytes);
  }

  private unreadable(source: LinkSource): DeliverFileResponse {
    return this.refusal(LinkFileResultCode.UNREADABLE, source.filename, undefined, source.mimeType);
  }

  private refusal(
    code: LinkFileResultCode,
    sourceName: string,
    httpStatus?: number,
    sourceMime?: string,
  ): DeliverFileResponse {
    return {
      code,
      sourceName,
      ...(httpStatus === undefined ? {} : { httpStatus }),
      ...(sourceMime === undefined ? {} : { sourceMimeType: sourceMime }),
    };
  }

  private maxBytes(): number {
    return this.settings.get(fileSettingsRegistry.settings.linkMaxDownloadMb) * BYTES_PER_MEGABYTE;
  }
}
