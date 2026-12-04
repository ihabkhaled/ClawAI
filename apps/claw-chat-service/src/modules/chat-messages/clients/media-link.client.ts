import { Injectable, Logger } from '@nestjs/common';
import {
  type MediaLinkDescribeItem,
  type MediaLinkDescribeResponse,
  MediaLinkFailureCode,
  type MediaLinkFetchRequest,
  type MediaLinkFetchResponse,
} from '@claw/shared-types';

import { AppConfig } from '../../../app/config/app.config';
import { buildInterServiceAuthHeader, httpRequest } from '../../../common/utilities';
import {
  FILE_CREDIT_REFUSALS,
  MEDIA_LINK_DESCRIBE_PATH,
  MEDIA_LINK_DESCRIBE_TIMEOUT_MS,
  MEDIA_LINK_FETCH_PATH,
  MEDIA_LINK_FETCH_TIMEOUT_MS,
  MEDIA_LINK_PREFERRED_LANGUAGES,
} from '../constants/media-link.constants';
import type { FileIngestionState } from '../types/context.types';
import type { FileIngestionAnswer } from '../types/media-link-turn.types';
import type { MediaTranscriptRefusal } from '../../../common/enums/media-transcript-refusal.enum';

/** live-service's two media-link routes and the state of what it stored. None throws: a link never fails a turn. */
@Injectable()
export class MediaLinkClient {
  private readonly logger = new Logger(MediaLinkClient.name);

  /** Empty when live-service cannot answer: the turn then behaves as it did before links were read. */
  async describe(userId: string, urls: readonly string[]): Promise<MediaLinkDescribeItem[]> {
    if (urls.length === 0) {
      return [];
    }
    try {
      const response = await httpRequest<MediaLinkDescribeResponse>({
        url: `${AppConfig.get().LIVE_SERVICE_URL}${MEDIA_LINK_DESCRIBE_PATH}`,
        method: 'POST',
        headers: { Authorization: buildInterServiceAuthHeader() },
        body: {
          userId,
          urls: [...urls],
          preferredLanguages: [...MEDIA_LINK_PREFERRED_LANGUAGES],
        },
        timeoutMs: MEDIA_LINK_DESCRIBE_TIMEOUT_MS,
      });
      if (!response.ok || !Array.isArray(response.data.items)) {
        this.logger.warn(`describe: status=${String(response.status)}`);
        return [];
      }
      return response.data.items;
    } catch (error: unknown) {
      this.logger.warn(`describe: ${error instanceof Error ? error.message : 'unknown'}`);
      return [];
    }
  }

  /** file-service's processing state of a downloaded video; null when it cannot say. */
  async ingestionState(fileId: string, userId: string): Promise<FileIngestionState | null> {
    return (await this.readIngestion(fileId, userId))?.ingestionStatus ?? null;
  }

  /** Why the user's credit left a recording without a transcript, or null. */
  async transcriptRefusal(fileId: string, userId: string): Promise<MediaTranscriptRefusal | null> {
    const refusal = (await this.readIngestion(fileId, userId))?.creditRefusal;
    return new Map(Object.entries(FILE_CREDIT_REFUSALS)).get(refusal ?? '') ?? null;
  }

  private async readIngestion(fileId: string, userId: string): Promise<FileIngestionAnswer | null> {
    try {
      const response = await httpRequest<FileIngestionAnswer>({
        url: `${AppConfig.get().FILE_SERVICE_URL}/api/v1/internal/files/${encodeURIComponent(fileId)}/ingestion-state?userId=${encodeURIComponent(userId)}`,
        method: 'GET',
        headers: { Authorization: buildInterServiceAuthHeader() },
        timeoutMs: MEDIA_LINK_DESCRIBE_TIMEOUT_MS,
      });
      return response.ok ? response.data : null;
    } catch (error: unknown) {
      this.logger.warn(`readIngestion: ${error instanceof Error ? error.message : 'unknown'}`);
      return null;
    }
  }

  async fetch(
    request: MediaLinkFetchRequest,
    signal?: AbortSignal,
  ): Promise<MediaLinkFetchResponse> {
    try {
      const response = await httpRequest<MediaLinkFetchResponse>({
        url: `${AppConfig.get().LIVE_SERVICE_URL}${MEDIA_LINK_FETCH_PATH}`,
        method: 'POST',
        headers: { Authorization: buildInterServiceAuthHeader() },
        body: request,
        timeoutMs: MEDIA_LINK_FETCH_TIMEOUT_MS,
        ...(signal === undefined ? {} : { signal }),
      });
      if (!response.ok) {
        this.logger.warn(`fetch: status=${String(response.status)}`);
        return { ok: false, code: MediaLinkFailureCode.UNAVAILABLE };
      }
      const { data } = response;
      return data.ok === true && typeof data.fileId === 'string' && data.fileId.length > 0
        ? data
        : { ok: false, code: data.ok === false ? data.code : MediaLinkFailureCode.UNAVAILABLE };
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'unknown';
      this.logger.warn(`fetch: ${message}`);
      return {
        ok: false,
        code:
          error instanceof Error && error.name === 'AbortError'
            ? MediaLinkFailureCode.TIMEOUT
            : MediaLinkFailureCode.UNAVAILABLE,
      };
    }
  }
}
