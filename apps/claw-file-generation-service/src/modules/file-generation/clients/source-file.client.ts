import { HttpStatus } from '@nestjs/common';
import { FileErrorCode, type FileFormat, resolveFileFormat } from '@claw/shared-types';
import axios from 'axios';

import { AppConfig } from '../../../app/config/app.config';
import { LimitUnit } from '../../../common/enums';
import { buildInterServiceAuthHeader } from '../../../common/utilities';
import { SOURCE_FILE_TIMEOUT_MS } from '../constants/source-file.constants';
import { FileJobError } from '../errors/file-job.error';
import { sourceFileSchema } from '../schemas/source-file.schema';
import { type SourceFile } from '../types/file-render-job.types';

/**
 * Reads one owned file for a renderer. file-service scanned every byte when it stored the file
 * (rules/73) and answers any id, so the owner is checked here before the bytes are asked for.
 */
export class SourceFileClient {
  async load(
    fileId: string,
    userId: string,
    maxBytesFor: (format: FileFormat) => number,
    signal: AbortSignal,
  ): Promise<SourceFile> {
    const base = `${AppConfig.get().FILE_SERVICE_URL}/api/v1/internal/files`;
    const id = encodeURIComponent(fileId);
    const options = {
      headers: { Authorization: buildInterServiceAuthHeader() },
      timeout: SOURCE_FILE_TIMEOUT_MS,
      signal,
    };
    const { data } = await this.get(`${base}/metadata-internal/${id}`, options);
    const file = sourceFileSchema.safeParse(data);
    // Someone else's file answers exactly like a missing one.
    if (!file.success || file.data.userId !== userId) {
      throw new FileJobError(FileErrorCode.SOURCE_MISSING);
    }
    const { filename, retentionExpiresAt, sizeBytes } = file.data;
    if (retentionExpiresAt !== null && retentionExpiresAt <= new Date()) {
      throw new FileJobError(FileErrorCode.EXPIRED);
    }
    const format = resolveFileFormat(filename.slice(filename.lastIndexOf('.')));
    if (format === null) {
      throw new FileJobError(FileErrorCode.UNSUPPORTED_SOURCE);
    }
    const limit = maxBytesFor(format);
    if (sizeBytes > limit) {
      throw new FileJobError(FileErrorCode.LIMIT_EXCEEDED, {
        limit,
        got: sizeBytes,
        what: LimitUnit.BYTES,
      });
    }
    const reply = await this.get(`${base}/download-internal/${id}`, {
      ...options,
      responseType: 'arraybuffer',
      maxContentLength: limit,
    });
    return { bytes: Buffer.from(reply.data as ArrayBuffer), format };
  }

  private async get(
    url: string,
    options: Parameters<typeof axios.get>[1],
  ): Promise<{ data: unknown }> {
    try {
      return await axios.get<unknown>(url, options);
    } catch (error: unknown) {
      // Never an axios error: the runner reads those as a failed save.
      const gone = axios.isAxiosError(error) && error.response?.status === HttpStatus.NOT_FOUND;
      throw new FileJobError(
        gone ? FileErrorCode.SOURCE_MISSING : FileErrorCode.ENGINE_UNAVAILABLE,
      );
    }
  }
}
