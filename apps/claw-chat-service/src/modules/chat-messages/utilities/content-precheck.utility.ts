import { Logger } from '@nestjs/common';

import { AppConfig } from '../../../app/config/app.config';
import type { ImageMaskRefusalCode } from '../../../common/enums';
import { buildInterServiceAuthHeader, httpRequest } from '../../../common/utilities';
import { VIDEO_SERVICE_TIMEOUT_MS } from '../constants/video-generation.constants';
import type { ContentPrecheckRequest } from '../types/content-precheck.types';
import { readImageMaskRefusalCode } from './image-mask-refusal.utility';

const logger = new Logger('ContentPrecheck');

/** The turn goes on; the line says which check did not answer. Never carries the user's words. */
function warnUnanswered(request: ContentPrecheckRequest, reason: string): void {
  logger.warn(`content precheck did not answer surface=${request.surface} reason=${reason}`);
}

/**
 * Asks image-service's content gate about a request before a paid step is taken for it. Only a refusal is
 * returned. Anything else (allowed, or the route cannot be reached) lets the turn go on: the media route still
 * checks the final prompt or storyboard before anything is made.
 */
export async function readContentPrecheckRefusal(
  request: ContentPrecheckRequest,
): Promise<ImageMaskRefusalCode | undefined> {
  try {
    const response = await httpRequest<unknown>({
      url: `${AppConfig.get().IMAGE_SERVICE_URL}/api/v1/internal/content-check`,
      method: 'POST',
      headers: { Authorization: buildInterServiceAuthHeader() },
      body: request,
      timeoutMs: VIDEO_SERVICE_TIMEOUT_MS,
    });
    if (response.ok) return undefined;
    const refusal = readImageMaskRefusalCode(response.status, response.data);
    if (refusal === undefined) warnUnanswered(request, `status=${String(response.status)}`);
    return refusal;
  } catch (error: unknown) {
    warnUnanswered(request, error instanceof Error ? error.name : 'unknown');
    return undefined;
  }
}
