import { convertWorkerSettings, WORKER_HEALTH_PATH } from '@claw/shared-convert';
import { CachedSettingsReader } from '@claw/shared-settings';
import { assertSafeRequestUrl, declaredHost } from '@claw/shared-utilities';
import { Injectable, Logger } from '@nestjs/common';

import { AppConfig } from '../../../app/config/app.config';
import { CONVERT_WORKER_PING_TIMEOUT_MS } from '../constants/convert-worker-health.constants';

/** Asks the convert worker whether it answers. This service starts and runs without it. */
@Injectable()
export class ConvertWorkerHealthClient {
  private readonly logger = new Logger(ConvertWorkerHealthClient.name);

  constructor(private readonly settings: CachedSettingsReader) {}

  /** Null while an admin has conversions switched off. Never throws. */
  async ping(): Promise<boolean | null> {
    if (!this.settings.get(convertWorkerSettings.settings.enabled)) {
      return null;
    }
    const baseUrl = AppConfig.get().CONVERT_WORKER_URL;
    try {
      const url = assertSafeRequestUrl(`${baseUrl}${WORKER_HEALTH_PATH}`, declaredHost(baseUrl));
      const response = await fetch(url, {
        redirect: 'error',
        signal: AbortSignal.timeout(CONVERT_WORKER_PING_TIMEOUT_MS),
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
