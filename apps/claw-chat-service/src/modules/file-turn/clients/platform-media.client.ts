import { Injectable, Logger } from '@nestjs/common';

import { AppConfig } from '../../../app/config/app.config';
import { buildInterServiceAuthHeader, httpRequest } from '../../../common/utilities';
import { PLATFORM_MEDIA_PATH } from '../constants/file-turn.constants';
import type { PlatformMediaAnswer, PlatformMediaRequest } from '../types/platform-media.types';
import { fileCallLimits } from '../utilities/file-job.utility';

/** live-service's hand-back of the sound or picture of a platform link. */
@Injectable()
export class PlatformMediaClient {
  private readonly logger = new Logger(PlatformMediaClient.name);

  /** Null when live-service could not answer; a refusal comes with its own sentence. */
  async deliver(
    request: PlatformMediaRequest,
    timeoutMs: number,
  ): Promise<PlatformMediaAnswer | null> {
    try {
      const response = await httpRequest<PlatformMediaAnswer>({
        url: `${AppConfig.get().LIVE_SERVICE_URL}${PLATFORM_MEDIA_PATH}`,
        method: 'POST',
        headers: { Authorization: buildInterServiceAuthHeader() },
        body: request,
        ...fileCallLimits(timeoutMs),
      });
      if (response.ok && typeof response.data.ok === 'boolean') {
        return response.data;
      }
      this.logger.warn(`deliver: status=${String(response.status)}`);
      return null;
    } catch (error: unknown) {
      this.logger.warn(`deliver: ${error instanceof Error ? error.message : 'error'}`);
      return null;
    }
  }
}
