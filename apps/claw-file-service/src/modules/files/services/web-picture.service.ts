import * as fsp from 'node:fs/promises';
import { join } from 'node:path';

import { jobCallTimeoutMs, prepareJob, sendJob } from '@claw/shared-convert';
import { CachedSettingsReader } from '@claw/shared-settings';
import {
  FileEngineId,
  FileFormat,
  FileOpType,
  FileResizeFit,
  LinkFileResultCode,
  WebPictureMiss,
  type WebPictureRead,
} from '@claw/shared-types';
import { createScratchDirectory, sweepScratchDirectories } from '@claw/shared-utilities';
import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';

import { AppConfig } from '../../../app/config/app.config';
import { readStagedFile, writeStagedFile } from '../../../common/utilities/file-storage.utility';
import { detectMimeTypeFromBytes } from '../../../common/utilities/file-type-detection.utility';
import { imageSize } from '../../../common/utilities/image-normalization.utility';
import { downloadLink } from '../../../common/utilities/link-download.utility';
import { fileSettingsRegistry } from '../../tunable-settings/settings/file.settings';
import { PIXELS_PER_MEGAPIXEL } from '../constants/link-file.constants';
import {
  WEB_PICTURE_FILENAME,
  WEB_PICTURE_FORMATS,
  WEB_PICTURE_MAX_COPY_BYTES,
  WEB_PICTURE_MS_PER_DAY,
  WEB_PICTURE_STAGING_PREFIX,
} from '../constants/web-picture.constants';
import { BYTES_PER_MEGABYTE } from '../constants/zip-expansion.constants';
import type { StoreWebPictureDto } from '../dto/web-picture.dto';
import type { PixelSize } from '../types/image-normalization.types';
import { FilesService } from './files.service';

/**
 * The picture of a cited web page as a small copy of our own (ADR-359). The order is fixed (rule 73):
 * fetch through the pinned egress, name the type from the bytes, scan, and only then read its size and
 * re-encode it in the isolated convert worker, which drops metadata and anything hidden in the file. The
 * original is never stored or handed on, and the copy is scanned again before it is kept.
 */
@Injectable()
export class WebPictureService implements OnModuleInit {
  private readonly logger = new Logger(WebPictureService.name);

  constructor(
    private readonly files: FilesService,
    private readonly settings: CachedSettingsReader,
  ) {}

  /** A crash skips the cleanup of a picture being copied. */
  async onModuleInit(): Promise<void> {
    await sweepScratchDirectories(WEB_PICTURE_STAGING_PREFIX);
  }

  /** Never throws for anything a website can cause. The address is never logged. */
  async read(url: string): Promise<WebPictureRead> {
    const download = await downloadLink(url, {
      maxBytes:
        this.settings.get(fileSettingsRegistry.settings.webPictureMaxDownloadMb) *
        BYTES_PER_MEGABYTE,
      timeoutMs: this.settings.get(fileSettingsRegistry.settings.webPictureDownloadTimeoutMs),
    });
    if (!download.ok) {
      return this.miss(
        download.code === LinkFileResultCode.TOO_LARGE
          ? WebPictureMiss.TOO_LARGE
          : WebPictureMiss.UNREACHABLE,
      );
    }
    const { buffer } = download;
    const mimeType = (await detectMimeTypeFromBytes(buffer)) ?? '';
    const format = WEB_PICTURE_FORMATS.get(mimeType);
    if (format === undefined) {
      return this.miss(WebPictureMiss.NOT_A_PICTURE);
    }
    const name = `web-picture.${format}`;
    try {
      await this.files.scanBeforeUse(name, mimeType, buffer);
    } catch {
      return this.miss(WebPictureMiss.NOT_CLEAN);
    }
    const copied = await this.copy(buffer, name, format);
    return copied.ok ? { ...copied, finalUrl: download.finalUrl } : copied;
  }

  async store(request: StoreWebPictureDto): Promise<{ fileId: string }> {
    const days = this.settings.get(fileSettingsRegistry.settings.webPictureRetentionDays);
    return this.files.storeWebPicture(
      request.userId,
      WEB_PICTURE_FILENAME,
      Buffer.from(request.base64, 'base64'),
      new Date(Date.now() + days * WEB_PICTURE_MS_PER_DAY),
    );
  }

  private async copy(buffer: Buffer, name: string, format: FileFormat): Promise<WebPictureRead> {
    try {
      const size = await imageSize(buffer);
      const sizeMiss = this.sizeMiss(size);
      const copy = sizeMiss === null ? await this.reencode(buffer, name, format, size) : null;
      return copy === null || copy.length > WEB_PICTURE_MAX_COPY_BYTES
        ? this.miss(sizeMiss ?? WebPictureMiss.NOT_CONVERTED)
        : { ok: true, base64: copy.toString('base64'), ...(await imageSize(copy)) };
    } catch (error: unknown) {
      this.logger.warn(`copy: failed (${error instanceof Error ? error.name : 'unknown'})`);
      return this.miss(WebPictureMiss.NOT_CONVERTED);
    }
  }

  /** Read from the header only: an over-sized picture is refused before a pixel is unpacked. */
  private sizeMiss({ width, height }: PixelSize): WebPictureMiss | null {
    const { webPictureMinSidePx, webPictureMaxMegapixels } = fileSettingsRegistry.settings;
    const mostPixels = this.settings.get(webPictureMaxMegapixels) * PIXELS_PER_MEGAPIXEL;
    if (width * height > mostPixels) {
      return WebPictureMiss.TOO_LARGE;
    }
    return Math.min(width, height) < this.settings.get(webPictureMinSidePx)
      ? WebPictureMiss.TOO_SMALL
      : null;
  }

  /** The copy, or null when the worker made none. */
  private async reencode(
    buffer: Buffer,
    name: string,
    format: FileFormat,
    size: PixelSize,
  ): Promise<Buffer | null> {
    // A square no larger than the picture, so nothing is enlarged and a camera's rotation flag changes nothing.
    const side = Math.min(
      this.settings.get(fileSettingsRegistry.settings.webPictureMaxSidePx),
      Math.max(size.width, size.height),
    );
    const prepared = prepareJob(
      {
        engine: FileEngineId.IMAGE,
        inputs: [{ format, bytes: buffer.length, name }],
        ops: [
          {
            type: FileOpType.RESIZE,
            width: side,
            height: side,
            fit: FileResizeFit.CONTAIN,
          },
          { type: FileOpType.COMPRESS, targetBytes: WEB_PICTURE_MAX_COPY_BYTES },
        ],
        outputFormat: FileFormat.JPG,
        locale: 'en',
        secrets: {},
      },
      this.settings,
    );
    if (!prepared.ok) {
      this.logger.warn(`reencode: refused (${prepared.errorCode})`);
      return null;
    }
    const directory = await createScratchDirectory(WEB_PICTURE_STAGING_PREFIX);
    try {
      const inputPath = join(directory, name);
      await writeStagedFile(inputPath, buffer);
      const { header, files } = await sendJob({
        baseUrl: AppConfig.get().CONVERT_WORKER_URL,
        header: prepared.header,
        inputPaths: [inputPath],
        outputDir: directory,
        signal: AbortSignal.timeout(jobCallTimeoutMs(prepared.header)),
      });
      const [output] = files;
      return header.ok && output !== undefined ? await readStagedFile(output) : null;
    } finally {
      await fsp.rm(directory, { recursive: true, force: true });
    }
  }

  private miss(miss: WebPictureMiss): WebPictureRead {
    this.logger.log(`read: no picture (${miss})`);
    return { ok: false, miss };
  }
}
