import { Injectable, Logger } from '@nestjs/common';
import { assertSafeRequestUrl, declaredHost } from '@claw/shared-utilities';

import { AppConfig } from '../../../app/config/app.config';
import {
  PLATFORM_CONTENT_SCAN_PATH,
  PLATFORM_CONTENT_SCAN_TIMEOUT_MS,
} from '../constants/platform-content.constants';
import type {
  PlatformContentScanRequest,
  PlatformContentScanVerdict,
} from '../types/platform-content-scan.types';

/**
 * file-service's scan (ADR-262, rule 73): every body fetched from a platform is judged here BEFORE it is
 * parsed. Nothing is stored there. It never throws and never guesses: only a 200 `{ clean: true }` is a clean
 * verdict; a 422, a 503, a timeout or an unreadable answer is a refusal.
 */
@Injectable()
export class PlatformContentScanClient {
  private readonly logger = new Logger(PlatformContentScanClient.name);

  async scan(request: PlatformContentScanRequest): Promise<PlatformContentScanVerdict> {
    try {
      const config = AppConfig.get();
      const url = `${config.FILE_SERVICE_URL}${PLATFORM_CONTENT_SCAN_PATH}`;
      assertSafeRequestUrl(url, declaredHost(config.FILE_SERVICE_URL));
      const response = await fetch(url, {
        method: 'POST',
        redirect: 'error',
        headers: {
          Authorization: `Service ${config.INTER_SERVICE_AUTH_TOKEN}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          filename: request.filename,
          mimeType: request.mimeType,
          contentBase64: request.bytes.toString('base64'),
        }),
        signal: AbortSignal.any([
          request.signal,
          AbortSignal.timeout(PLATFORM_CONTENT_SCAN_TIMEOUT_MS),
        ]),
      });
      if (!response.ok) {
        return { clean: false, reason: `scan answered HTTP ${String(response.status)}` };
      }
      const body = (await response.json()) as { clean?: unknown };
      return body.clean === true ? { clean: true } : { clean: false, reason: 'scan was not clean' };
    } catch (error) {
      this.logger.warn(
        `platform-content scan unavailable: ${error instanceof Error ? error.name : 'unknown'}`,
      );
      return { clean: false, reason: 'scanner unavailable' };
    }
  }
}
