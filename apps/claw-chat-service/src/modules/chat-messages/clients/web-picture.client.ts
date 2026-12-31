import { Injectable, Logger } from '@nestjs/common';
import type { WebPictureRead } from '@claw/shared-types';
import type { z } from 'zod';

import { AppConfig } from '../../../app/config/app.config';
import { buildInterServiceAuthHeader, httpRequest } from '../../../common/utilities';
import {
  READ_WEB_PICTURE_PATH,
  STORE_WEB_PICTURE_PATH,
} from '../constants/answer-pictures.constants';
import { storedWebPictureSchema, webPictureReadSchema } from '../dto/answer-pictures.dto';
import type { PictureCandidate, PictureSource } from '../types/answer-pictures.types';
import {
  gatewayAllowedPictureAddresses,
  gatewayPagePictures,
} from '../utilities/research-gateway.utility';

/** The sibling calls behind picture cards (ADR-359). Never throws: a failure is one picture fewer. */
@Injectable()
export class WebPictureClient {
  private readonly logger = new Logger(WebPictureClient.name);

  /** Which of these pages name a picture. research-service answers from pages it already read. */
  async findOnPages(
    sources: readonly PictureSource[],
    timeoutMs: number,
  ): Promise<PictureCandidate[]> {
    const pictures = await gatewayPagePictures(
      sources.map(({ url }) => url),
      timeoutMs,
    );
    return sources.flatMap((source) => {
      const pictureUrl = pictures.get(source.url);
      return pictureUrl === undefined ? [] : [{ ...source, pictureUrl }];
    });
  }

  /** A scanned, re-encoded copy; file-service fetches it, this service never opens the address. */
  async read(
    pictureUrl: string,
    timeoutMs: number,
  ): Promise<Extract<WebPictureRead, { ok: true }> | null> {
    const reply = await this.post(
      `${AppConfig.get().FILE_SERVICE_URL}${READ_WEB_PICTURE_PATH}`,
      { url: pictureUrl },
      webPictureReadSchema,
      timeoutMs,
    );
    return reply?.ok === true ? reply : null;
  }

  /**
   * Which of these addresses research-service's domain lists allow. file-service follows a picture's redirects without
   * those lists, so where a picture really came from is asked afterwards. No answer allows nothing.
   */
  async allowedAddresses(urls: readonly string[], timeoutMs: number): Promise<ReadonlySet<string>> {
    return gatewayAllowedPictureAddresses(urls, timeoutMs);
  }

  async store(userId: string, base64: string, timeoutMs: number): Promise<string | null> {
    const reply = await this.post(
      `${AppConfig.get().FILE_SERVICE_URL}${STORE_WEB_PICTURE_PATH}`,
      { userId, base64 },
      storedWebPictureSchema,
      timeoutMs,
    );
    return reply?.fileId ?? null;
  }

  private async post<T>(
    url: string,
    body: unknown,
    schema: z.ZodType<T>,
    timeoutMs: number,
  ): Promise<T | null> {
    try {
      const response = await httpRequest<unknown>({
        url,
        method: 'POST',
        headers: { Authorization: buildInterServiceAuthHeader() },
        body,
        timeoutMs,
      });
      const parsed = schema.safeParse(response.data);
      if (response.ok && parsed.success) {
        return parsed.data;
      }
      this.logger.warn(`post: ${new URL(url).pathname} answered ${String(response.status)}`);
    } catch (error: unknown) {
      this.logger.warn(
        `post: ${new URL(url).pathname} failed (${error instanceof Error ? error.name : 'unknown'})`,
      );
    }
    return null;
  }
}
