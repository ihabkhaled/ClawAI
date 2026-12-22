import { Injectable, Logger } from '@nestjs/common';

import { AppConfig } from '../../../app/config/app.config';
import { BusinessException } from '../../../common/errors';
import { buildInterServiceAuthHeader, httpRequest } from '../../../common/utilities';
import type { FileGenerateResponse } from '../types/execution.types';

/** Hands real content to file-generation-service to be laid out as a file. */
@Injectable()
export class FileRenderClient {
  private readonly logger = new Logger(FileRenderClient.name);

  async generate(body: {
    prompt: string;
    content: string;
    format: string;
    provider: string;
    model: string;
    userId: string;
  }): Promise<string> {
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
}
