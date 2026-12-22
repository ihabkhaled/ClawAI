import { Injectable, Logger } from '@nestjs/common';

import { AppConfig } from '../../../app/config/app.config';
import { buildInterServiceAuthHeader, httpRequest } from '../../../common/utilities';
import { GENERATED_ASSET_LOOKUP_TIMEOUT_MS } from '../constants/link-file.constants';
import type { GeneratedRef } from '../types/link-file-turn.types';

/** The stored file behind a picture or file this chat generated earlier. */
@Injectable()
export class GeneratedAssetClient {
  private readonly logger = new Logger(GeneratedAssetClient.name);

  /** Null when it is gone, not finished, or not this user's. */
  async fileIdOf(ref: GeneratedRef, userId: string): Promise<string | null> {
    const config = AppConfig.get();
    const base =
      ref.kind === 'image'
        ? `${config.IMAGE_SERVICE_URL}/api/v1/internal/images`
        : `${config.FILE_GENERATION_SERVICE_URL}/api/v1/internal/file-generations`;
    const response = await httpRequest<{ userId?: string; assets?: { storageKey?: string }[] }>({
      url: `${base}/${encodeURIComponent(ref.id)}`,
      method: 'GET',
      headers: { Authorization: buildInterServiceAuthHeader() },
      timeoutMs: GENERATED_ASSET_LOOKUP_TIMEOUT_MS,
    });
    if (!response.ok || response.data.userId !== userId) {
      this.logger.warn(`fileIdOf: ${ref.kind} ${ref.id} status=${String(response.status)}`);
      return null;
    }
    return response.data.assets?.at(0)?.storageKey ?? null;
  }
}
