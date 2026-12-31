import { Injectable, Logger } from '@nestjs/common';

import { AppConfig } from '../../../app/config/app.config';
import type { HttpResponse } from '../../../common/types/http-client.type';
import { buildInterServiceAuthHeader, httpRequest } from '../../../common/utilities';
import {
  ATTACHMENT_LOOKUP_TIMEOUT_MS,
  FILE_CELLS_PATH,
  FILE_INGESTION_STATE_PATH,
  FILE_REFUSED_STATUSES,
  FILE_TEXT_ONLY_CONTENT_PATH,
} from '../constants/attachment-modality.constants';
import type { FileIngestionStateWire } from '../types/attachment-modality.types';
import type { FileContentResponse } from '../types/context.types';
import type { WorkbookCells } from '../types/workbook-cells.types';
import { workbookCellsSchema } from '../constants/workbook-cells.constants';

/**
 * Small, bounded reads of a turn's attachments BEFORE the turn is routed
 * (multimodal batch 8): their mime types, for AUTO's modality fit, and their
 * derived text without the bytes, for the research planner's digest.
 *
 * Owner-checked by file-service (the user id travels with every call). Never
 * throws: a file that cannot be read in time is simply left out, and the
 * turn is routed exactly as it would have been without the attachment
 * signal.
 */
@Injectable()
export class AttachmentInfoClient {
  private readonly logger = new Logger(AttachmentInfoClient.name);

  /** The attachments' mime types, in order; unreadable ones left out. */
  async mimeTypes(fileIds: readonly string[], userId: string): Promise<string[]> {
    const answers = await Promise.all(
      fileIds.map(async (fileId) => {
        const data = await this.get<FileIngestionStateWire>(
          FILE_INGESTION_STATE_PATH,
          fileId,
          userId,
        );
        return typeof data?.mimeType === 'string' ? data.mimeType : null;
      }),
    );
    return answers.filter((mime): mime is string => mime !== null);
  }

  /** The files file-service says this user does not have. One it could not answer for is not named. */
  async refusedIds(fileIds: readonly string[], userId: string): Promise<string[]> {
    const answers = await Promise.all(
      fileIds.map(async (fileId) => {
        const response = await this.request(FILE_INGESTION_STATE_PATH, fileId, userId);
        return response !== null && FILE_REFUSED_STATUSES.has(response.status) ? fileId : null;
      }),
    );
    return answers.filter((fileId): fileId is string => fileId !== null);
  }

  /** The attachments' derived text (transcript, OCR, document) without their bytes. */
  async textOnly(fileIds: readonly string[], userId: string): Promise<FileContentResponse[]> {
    const answers = await Promise.all(
      fileIds.map(async (fileId) =>
        this.get<FileContentResponse>(FILE_TEXT_ONLY_CONTENT_PATH, fileId, userId),
      ),
    );
    return answers.filter(
      (file): file is FileContentResponse =>
        file !== null && typeof file.filename === 'string' && typeof file.mimeType === 'string',
    );
  }

  /** The filled cells of a workbook; null when it cannot be read. */
  async cells(fileId: string, userId: string): Promise<WorkbookCells | null> {
    const answer = await this.get<unknown>(FILE_CELLS_PATH, fileId, userId);
    return workbookCellsSchema.safeParse(answer).data ?? null;
  }

  private async get<T>(path: string, fileId: string, userId: string): Promise<T | null> {
    const response = await this.request<T>(path, fileId, userId);
    return response?.ok === true ? response.data : null;
  }

  /** Null when file-service did not answer in time. */
  private async request<T>(
    path: string,
    fileId: string,
    userId: string,
  ): Promise<HttpResponse<T> | null> {
    try {
      return await httpRequest<T>({
        url: `${AppConfig.get().FILE_SERVICE_URL}${path
          .replace('{FILE_ID}', encodeURIComponent(fileId))
          .replace('{USER_ID}', encodeURIComponent(userId))}`,
        method: 'GET',
        headers: { Authorization: buildInterServiceAuthHeader() },
        timeoutMs: ATTACHMENT_LOOKUP_TIMEOUT_MS,
      });
    } catch (error: unknown) {
      this.logger.warn(
        `get: fileId=${fileId} unavailable — ${error instanceof Error ? error.name : 'error'}`,
      );
      return null;
    }
  }
}
