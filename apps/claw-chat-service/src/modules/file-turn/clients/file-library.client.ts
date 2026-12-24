import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { FileErrorCode } from '@claw/shared-types';

import { AppConfig } from '../../../app/config/app.config';
import { buildInterServiceAuthHeader, httpRequest } from '../../../common/utilities';
import {
  FILE_LOOKUP_TIMEOUT_MS,
  FILE_MANAGE_PATH,
  FILE_METADATA_PATH,
} from '../constants/file-turn.constants';
import type {
  FileDeletePreview,
  FileDeleteResult,
  FileLibraryAnswer,
  FileLibrarySearch,
  FileLibrarySearchResult,
  StoredFileInfo,
} from '../types/file-library.types';

/** The user's stored files: what one is, a search, and the two halves of a delete. */
@Injectable()
export class FileLibraryClient {
  private readonly logger = new Logger(FileLibraryClient.name);

  /**
   * Name, type and size; null when the file is gone or is not this user's. Throws when the service
   * did not answer, so a file is never called missing because nobody could look.
   */
  async info(fileId: string, userId: string): Promise<StoredFileInfo | null> {
    const response = await httpRequest<(StoredFileInfo & { userId?: string }) | null>({
      url: `${AppConfig.get().FILE_SERVICE_URL}${FILE_METADATA_PATH}/${encodeURIComponent(fileId)}`,
      method: 'GET',
      headers: { Authorization: buildInterServiceAuthHeader() },
      timeoutMs: FILE_LOOKUP_TIMEOUT_MS,
    });
    if (response.status >= HttpStatus.INTERNAL_SERVER_ERROR) {
      throw new Error(`file-service answered ${String(response.status)}`);
    }
    const file = response.ok ? response.data : null;
    return file === null || file.userId !== userId || typeof file.filename !== 'string'
      ? null
      : { filename: file.filename, mimeType: file.mimeType, sizeBytes: Number(file.sizeBytes) };
  }

  search(
    userId: string,
    query: FileLibrarySearch,
  ): Promise<FileLibraryAnswer<FileLibrarySearchResult>> {
    return this.post('search', { userId, ...query });
  }

  /** Names what would go. Nothing is deleted by it. */
  preview(
    userId: string,
    target: { fileIds: string[] } | { query: string },
  ): Promise<FileLibraryAnswer<FileDeletePreview>> {
    return this.post('delete-preview', { userId, ...target });
  }

  confirm(userId: string, confirmationToken: string): Promise<FileLibraryAnswer<FileDeleteResult>> {
    return this.post('delete-confirm', { userId, confirmationToken });
  }

  private async post<T>(route: string, body: object): Promise<FileLibraryAnswer<T>> {
    try {
      const response = await httpRequest<T>({
        url: `${AppConfig.get().FILE_SERVICE_URL}${FILE_MANAGE_PATH}/${route}`,
        method: 'POST',
        headers: { Authorization: buildInterServiceAuthHeader() },
        body,
        timeoutMs: FILE_LOOKUP_TIMEOUT_MS,
      });
      if (response.ok) {
        return { ok: true, data: response.data };
      }
      const refused: unknown = response.data;
      const code: unknown =
        typeof refused === 'object' && refused !== null ? Reflect.get(refused, 'code') : undefined;
      this.logger.warn(`${route}: status=${String(response.status)} code=${String(code)}`);
      return {
        ok: false,
        code: typeof code === 'string' ? code : FileErrorCode.ENGINE_UNAVAILABLE,
      };
    } catch (error: unknown) {
      this.logger.warn(`${route}: ${error instanceof Error ? error.message : 'error'}`);
      return { ok: false, code: FileErrorCode.ENGINE_UNAVAILABLE };
    }
  }
}
