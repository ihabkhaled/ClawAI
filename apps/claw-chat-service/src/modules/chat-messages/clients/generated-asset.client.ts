import { Injectable, Logger } from '@nestjs/common';

import { AppConfig } from '../../../app/config/app.config';
import { buildInterServiceAuthHeader, httpRequest } from '../../../common/utilities';
import {
  GENERATED_ASSET_LOOKUP_TIMEOUT_MS,
  GENERATED_MEDIA_PATHS,
} from '../constants/link-file.constants';
import type { GeneratedRef } from '../types/link-file-turn.types';

/** The stored file behind a picture, video, sound or document this chat generated earlier. */
@Injectable()
export class GeneratedAssetClient {
  private readonly logger = new Logger(GeneratedAssetClient.name);

  /** Null when it is gone, not finished, or not this user's. */
  async fileIdOf(ref: GeneratedRef, userId: string): Promise<string | null> {
    return ref.kind === 'file' ? this.documentFile(ref.id, userId) : this.mediaFile(ref, userId);
  }

  /** image-service answers the owner only, with the file of the attempt that delivered. */
  private async mediaFile(ref: GeneratedRef, userId: string): Promise<string | null> {
    const path = GENERATED_MEDIA_PATHS.get(ref.kind);
    if (path === undefined) {
      return null;
    }
    const found = await this.read<{ fileId?: string | null }>(
      ref,
      `${AppConfig.get().IMAGE_SERVICE_URL}${path}/${encodeURIComponent(ref.id)}/stored-file?userId=${encodeURIComponent(userId)}`,
    );
    return found?.fileId ?? null;
  }

  private async documentFile(id: string, userId: string): Promise<string | null> {
    const found = await this.read<{ userId?: string; assets?: { storageKey?: string }[] }>(
      { kind: 'file', id },
      `${AppConfig.get().FILE_GENERATION_SERVICE_URL}/api/v1/internal/file-generations/${encodeURIComponent(id)}`,
    );
    return found?.userId === userId ? (found.assets?.at(0)?.storageKey ?? null) : null;
  }

  private async read<T>(ref: GeneratedRef, url: string): Promise<T | null> {
    const response = await httpRequest<T>({
      url,
      method: 'GET',
      headers: { Authorization: buildInterServiceAuthHeader() },
      timeoutMs: GENERATED_ASSET_LOOKUP_TIMEOUT_MS,
    });
    if (!response.ok) {
      this.logger.warn(`fileIdOf: ${ref.kind} ${ref.id} status=${String(response.status)}`);
      return null;
    }
    return response.data;
  }
}
