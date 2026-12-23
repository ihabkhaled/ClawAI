import { readFile } from 'node:fs/promises';

import { assertSafeRequestUrl, declaredHost } from '@claw/shared-utilities';

import { Injectable } from '@nestjs/common';

import { AppConfig } from '../../../app/config/app.config';
import {
  MEDIA_LINK_FILES_PATH,
  MEDIA_LINK_TOO_LARGE_STORE_CODE,
} from '../../media-links/constants/media-link-ytdlp.constants';
import { MEDIA_LINK_STORE_TIMEOUT_MS } from '../../media-links/constants/media-link-timing.constants';
import { PlatformMediaRefusal } from '../enums/platform-media-refusal.enum';
import { PlatformMediaError } from '../errors/platform-media.error';
import type { MediaLinkStoreRequest } from '../../media-links/types/media-link.types';
import { PLATFORM_MEDIA_LARGEST_FILE_MB } from '../constants/platform-media.constants';

/**
 * Stores a hand-back through file-service's generated-media routes (Service auth). They scan like an
 * upload and store the file as finished, with no extraction job. `upload-internal` must not be used
 * here: it starts a transcription or a video analysis on the user's credit, which nobody asked for.
 */
@Injectable()
export class PlatformMediaFileStoreClient {
  async store(request: MediaLinkStoreRequest): Promise<string> {
    const app = AppConfig.get();
    const kind = request.mimeType.startsWith('video/') ? 'video' : 'audio';
    const url = `${app.FILE_SERVICE_URL}${MEDIA_LINK_FILES_PATH}/store-generated-${kind}`;
    assertSafeRequestUrl(url, declaredHost(app.FILE_SERVICE_URL));
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- the converted file of the run's own temp directory
    const bytes = await readFile(request.path);
    const response = await fetch(url, {
      method: 'POST',
      redirect: 'error',
      headers: {
        'content-type': 'application/json',
        Authorization: `Service ${app.INTER_SERVICE_AUTH_TOKEN}`,
      },
      body: JSON.stringify({
        userId: request.userId,
        filename: request.filename,
        mimeType: request.mimeType,
        base64Data: bytes.toString('base64'),
        // Kept on the row, so whatever is made from this file inherits it.
        provenance: request.provenance,
      }),
      signal: AbortSignal.timeout(MEDIA_LINK_STORE_TIMEOUT_MS),
    });
    const body: unknown = await response.json().catch(() => null);
    const fileId =
      typeof body === 'object' && body !== null && 'fileId' in body ? body.fileId : null;
    if (response.ok && typeof fileId === 'string' && fileId !== '') return fileId;
    throw this.refusal(response.status, JSON.stringify(body));
  }

  private refusal(status: number, body: string): PlatformMediaError {
    if (status === 422) return new PlatformMediaError(PlatformMediaRefusal.UNSAFE_FILE);
    const tooLarge = status === 413 || body.includes(MEDIA_LINK_TOO_LARGE_STORE_CODE);
    return tooLarge
      ? new PlatformMediaError(PlatformMediaRefusal.TOO_LARGE, PLATFORM_MEDIA_LARGEST_FILE_MB)
      : new PlatformMediaError(PlatformMediaRefusal.UNAVAILABLE);
  }
}
