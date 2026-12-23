import { readFile } from 'node:fs/promises';

import { Injectable, Logger } from '@nestjs/common';
import { MediaLinkFailureCode } from '@claw/shared-types';
import { assertSafeRequestUrl, declaredHost } from '@claw/shared-utilities';

import { AppConfig } from '../../../app/config/app.config';
import {
  MEDIA_LINK_DELETE_TIMEOUT_MS,
  MEDIA_LINK_STORE_TIMEOUT_MS,
} from '../constants/media-link-timing.constants';
import {
  MEDIA_LINK_FILES_PATH,
  MEDIA_LINK_TOO_LARGE_STORE_CODE,
  MEDIA_LINK_UPLOAD_PATH,
} from '../constants/media-link-ytdlp.constants';
import { MediaLinkError } from '../errors/media-link.error';
import type { MediaLinkStoreRequest } from '../types/media-link.types';

/**
 * Stores a scanned video as the user's own file (file-service `upload-internal`, Service auth), so
 * the uploaded-video pipeline transcribes and watches it on the user's credit. file-service scans it
 * again with its whole pipeline before it is kept.
 */
@Injectable()
export class MediaLinkFileStoreClient {
  private readonly logger = new Logger(MediaLinkFileStoreClient.name);

  async store(request: MediaLinkStoreRequest): Promise<string> {
    const app = AppConfig.get();
    const url = `${app.FILE_SERVICE_URL}${MEDIA_LINK_UPLOAD_PATH}`;
    assertSafeRequestUrl(url, declaredHost(app.FILE_SERVICE_URL));
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- the scanned file of the run's own temp directory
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
        contentBase64: bytes.toString('base64'),
        provenance: request.provenance,
      }),
      signal: AbortSignal.timeout(MEDIA_LINK_STORE_TIMEOUT_MS),
    });
    const body: unknown = await response.json().catch(() => null);
    const fileId =
      typeof body === 'object' && body !== null && 'fileId' in body ? body.fileId : null;
    if (response.ok && typeof fileId === 'string' && fileId !== '') return fileId;
    throw new MediaLinkError(this.refusal(response.status, JSON.stringify(body)));
  }

  /** Removes a file nobody will be told about. Never throws: the request already failed. */
  async remove(userId: string, fileId: string): Promise<void> {
    const app = AppConfig.get();
    const id = encodeURIComponent(fileId);
    const url = `${app.FILE_SERVICE_URL}${MEDIA_LINK_FILES_PATH}/${id}?userId=${encodeURIComponent(userId)}`;
    assertSafeRequestUrl(url, declaredHost(app.FILE_SERVICE_URL));
    const response = await fetch(url, {
      method: 'DELETE',
      redirect: 'error',
      headers: { Authorization: `Service ${app.INTER_SERVICE_AUTH_TOKEN}` },
      signal: AbortSignal.timeout(MEDIA_LINK_DELETE_TIMEOUT_MS),
    }).catch(() => null);
    if (response?.ok !== true) {
      this.logger.warn(`an unclaimed link file was not deleted fileId=${fileId}`);
    }
  }

  private refusal(status: number, body: string): MediaLinkFailureCode {
    if (status === 422) return MediaLinkFailureCode.UNSAFE_FILE;
    const tooLarge = status === 413 || body.includes(MEDIA_LINK_TOO_LARGE_STORE_CODE);
    return tooLarge ? MediaLinkFailureCode.TOO_LARGE : MediaLinkFailureCode.UNAVAILABLE;
  }
}
