import { Injectable, Logger } from '@nestjs/common';

import { AppConfig } from '../../../app/config/app.config';
import { BusinessException } from '../../../common/errors';
import { buildInterServiceAuthHeader, httpRequest } from '../../../common/utilities';
import type { FileGenerateResponse } from '../types/execution.types';
import type { FileRenderBody } from '../types/file-render.types';

// invariant(wire): one database read by another service of this platform.
const FILE_JOB_LOOKUP_TIMEOUT_MS = 10_000;

/** Hands real content to file-generation-service to be laid out as a file. */
@Injectable()
export class FileRenderClient {
  private readonly logger = new Logger(FileRenderClient.name);

  async generate(body: FileRenderBody): Promise<string> {
    const response = await httpRequest<FileGenerateResponse>({
      url: `${AppConfig.get().FILE_GENERATION_SERVICE_URL}/api/v1/internal/file-generations/generate`,
      method: 'POST',
      headers: { Authorization: buildInterServiceAuthHeader() },
      body,
      timeoutMs: 30_000,
    });
    if (!response.ok) {
      this.logger.error(`generate: file-gen service returned status=${String(response.status)}`);
      throw new BusinessException(
        `File generation service returned status ${String(response.status)}`,
        'FILE_GENERATION_SERVICE_REQUEST_FAILED',
      );
    }
    return response.data.generationId;
  }

  /** The job made under this hold, or null when there is none. Throws when it cannot be read. */
  async findByReservation(reservationId: string, userId: string): Promise<string | null> {
    const response = await httpRequest<Partial<FileGenerateResponse> | null>({
      url: `${AppConfig.get().FILE_GENERATION_SERVICE_URL}/api/v1/internal/file-generations/by-reservation/${encodeURIComponent(reservationId)}?userId=${encodeURIComponent(userId)}`,
      method: 'GET',
      headers: { Authorization: buildInterServiceAuthHeader() },
      timeoutMs: FILE_JOB_LOOKUP_TIMEOUT_MS,
    });
    const generationId = response.data?.generationId;
    if (response.ok && typeof generationId === 'string') {
      return generationId;
    }
    if (response.status === 404) {
      return null;
    }
    this.logger.warn(`findByReservation: status=${String(response.status)}`);
    throw new BusinessException(
      `File generation service returned status ${String(response.status)}`,
      'FILE_GENERATION_SERVICE_REQUEST_FAILED',
    );
  }
}
