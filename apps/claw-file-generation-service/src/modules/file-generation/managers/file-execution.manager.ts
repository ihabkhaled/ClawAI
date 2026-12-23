import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { AppConfig } from '../../../app/config/app.config';
import axios from 'axios';
import { type FileFormat } from '../../../generated/prisma';
import { buildInterServiceAuthHeader, httpPost } from '@common/utilities';
import { BusinessException } from '../../../common/errors';
import { FORMAT_TO_EXTENSION, FORMAT_TO_MIME_TYPE } from '../../../common/constants';
import { type StoreFileResponse } from '../types/file-generation.types';
import { type FileRenderLimits } from '../types/file-render.types';
import { type StoreFileParams } from '../types/file-store.types';
import { defaultFileRenderLimits } from '../utilities/file-render-limits.utility';
import { withStoreRetries } from '../utilities/store-retry.utility';
import { convertToTxt } from '../adapters/txt.adapter';
import { convertToMarkdown } from '../adapters/md.adapter';
import { convertToJson } from '../adapters/json.adapter';
import { convertToCsv } from '../adapters/csv.adapter';
import { convertToHtml } from '../adapters/html.adapter';
import { convertToPdf } from '../adapters/pdf.adapter';
import { convertToDocx } from '../adapters/docx.adapter';
import { convertToPptx } from '../adapters/pptx.adapter';
import { convertToXlsx } from '../adapters/xlsx.adapter';
import { convertToZip } from '../adapters/zip.adapter';

@Injectable()
export class FileExecutionManager {
  private readonly logger = new Logger(FileExecutionManager.name);

  /** `title` names the document (PDF/DOCX metadata, HTML <title>); null uses its first heading. */
  async convert(
    content: string,
    format: string,
    title: string | null = null,
    limits: FileRenderLimits = defaultFileRenderLimits(),
    signal?: AbortSignal,
  ): Promise<Buffer> {
    this.logger.log(`convert: converting content to ${format} (${String(content.length)} chars)`);
    const upperFormat = format.toUpperCase();
    this.logger.debug(`convert: dispatching to ${upperFormat} converter`);

    let result: Buffer;
    switch (upperFormat) {
      case 'TXT':
        result = await convertToTxt(content, limits);
        break;
      case 'MD':
        result = await convertToMarkdown(content, limits);
        break;
      case 'JSON':
        result = await convertToJson(content, limits);
        break;
      case 'CSV':
        result = await convertToCsv(content, limits);
        break;
      case 'HTML':
        result = convertToHtml(content, title, limits);
        break;
      case 'PDF':
        result = await convertToPdf(content, title, limits, signal);
        break;
      case 'DOCX':
        result = await convertToDocx(content, title, limits);
        break;
      case 'XLSX':
        result = await convertToXlsx(content, title, limits);
        break;
      case 'PPTX':
        result = await convertToPptx(content, title, limits);
        break;
      case 'ZIP':
        result = await convertToZip(content, limits);
        break;
      default:
        // Never another format in the place of the asked one (ADR-315).
        this.logger.warn(`convert: unknown format "${format}"`);
        throw new BusinessException(
          `This service cannot write a ${upperFormat} file`,
          'UNSUPPORTED_FILE_FORMAT',
          HttpStatus.UNPROCESSABLE_ENTITY,
        );
    }
    this.logger.debug(`convert: conversion complete — outputSize=${String(result.length)} bytes`);
    return result;
  }

  /**
   * `expiresAt` goes with the bytes: file-service removes them then, also when this service died. A store that got no
   * answer is sent again under the same key, so file-service keeps one copy.
   */
  async storeFile(params: StoreFileParams): Promise<string> {
    this.logger.log(
      `storeFile: storing file "${params.filename}" format=${params.format} size=${String(params.buffer.length)} bytes`,
    );
    const config = AppConfig.get();
    const mimeType = FORMAT_TO_MIME_TYPE[params.format];
    this.logger.debug(`storeFile: resolved mimeType=${mimeType}`);
    const base64Data = params.buffer.toString('base64');
    this.logger.debug(`storeFile: base64 encoded — length=${String(base64Data.length)}`);

    this.logger.debug(`storeFile: sending to file service at ${config.FILE_SERVICE_URL}`);
    const { signal } = params;
    const response = await withStoreRetries(
      (timeout) =>
        httpPost<StoreFileResponse>(
          `${config.FILE_SERVICE_URL}/api/v1/internal/files/store-image`,
          {
            userId: params.userId,
            filename: params.filename,
            mimeType,
            base64Data,
            expiresAt: params.expiresAt.toISOString(),
            idempotencyKey: params.idempotencyKey,
          },
          { timeout, signal, headers: { Authorization: buildInterServiceAuthHeader() } },
        ),
      params.limits,
      signal,
    );

    this.logger.debug(`storeFile: file stored — fileId=${response.fileId}`);
    return response.fileId;
  }

  generateFilename(format: FileFormat): string {
    const { [format]: extension } = FORMAT_TO_EXTENSION;
    const timestamp = Date.now();
    const filename = `generated-${String(timestamp)}.${extension}`;
    this.logger.debug(`generateFilename: generated "${filename}" for format=${format}`);
    return filename;
  }

  /**
   * The stored bytes, streamed from file-service over the service token. The
   * browser never learns the file-service id or where the bytes live.
   */
  async openStoredFile(fileId: string): Promise<NodeJS.ReadableStream> {
    const config = AppConfig.get();
    const response = await axios.get<NodeJS.ReadableStream>(
      `${config.FILE_SERVICE_URL}/api/v1/internal/files/download-internal/${encodeURIComponent(fileId)}`,
      {
        responseType: 'stream',
        headers: { Authorization: buildInterServiceAuthHeader() },
        timeout: 30_000,
      },
    );
    return response.data;
  }

  /** Deletes stored bytes; the owner is checked by file-service. */
  async deleteStoredFile(fileId: string, userId: string): Promise<void> {
    const config = AppConfig.get();
    await axios.delete(
      `${config.FILE_SERVICE_URL}/api/v1/internal/files/${encodeURIComponent(fileId)}`,
      {
        params: { userId },
        headers: { Authorization: buildInterServiceAuthHeader() },
        timeout: 15_000,
        // Already gone counts as deleted, or the sweep would retry it forever.
        validateStatus: (status) => status < 300 || status === 404,
      },
    );
  }
}
