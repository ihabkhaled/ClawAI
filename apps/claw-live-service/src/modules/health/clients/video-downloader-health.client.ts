import { assertSafeRequestUrl, declaredHost } from '@claw/shared-utilities';
import { Injectable, Logger } from '@nestjs/common';

import { AppConfig } from '../../../app/config/app.config';
import { YTDLP_RUNNER_HEALTH_PATH } from '../../sources/constants/ytdlp-runner.constants';
import { VIDEO_DOWNLOADER_PING_TIMEOUT_MS } from '../constants/process-health.constants';

/** Asks the `video-downloader` container whether it answers, over the link this service already uses for it. */
@Injectable()
export class VideoDownloaderHealthClient {
  private readonly logger = new Logger(VideoDownloaderHealthClient.name);

  /** Null where no downloader is configured (yt-dlp then runs in this process). Never throws. */
  async ping(): Promise<boolean | null> {
    const baseUrl = AppConfig.ytdlpRemote()?.url;
    if (baseUrl === undefined) {
      return null;
    }
    try {
      const url = assertSafeRequestUrl(
        `${baseUrl}${YTDLP_RUNNER_HEALTH_PATH}`,
        declaredHost(baseUrl),
      );
      const response = await fetch(url, {
        redirect: 'error',
        signal: AbortSignal.timeout(VIDEO_DOWNLOADER_PING_TIMEOUT_MS),
      });
      await response.body?.cancel();
      return response.ok;
    } catch (error: unknown) {
      // The name only: a socket error's message holds the container's address.
      this.logger.debug(`ping: no answer (${error instanceof Error ? error.name : 'error'})`);
      return false;
    }
  }
}
