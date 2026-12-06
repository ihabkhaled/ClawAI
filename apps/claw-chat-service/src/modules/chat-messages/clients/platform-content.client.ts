import { Injectable } from '@nestjs/common';

import { readPlatformContent } from '../../../common/utilities';
import {
  PLATFORM_CONTENT_LINK_TIMEOUT_MS,
  PLATFORM_CONTENT_SERVICE_TIMEOUT_MS,
} from '../constants/media-link.constants';
import type { PlatformContentOutcome } from '../types/platform-content.types';
import { parsePlatformContentOutcome } from '../utilities/platform-content-link.utility';

/**
 * research-service's platform-content read (ADR-271 addendum): one public page as text, never a download. The call
 * itself lives with the other research calls (`common/utilities/research-client.utility.ts`, the research gateway
 * guard). Never throws: null means "no answer", and the link is then handled as it was before.
 */
@Injectable()
export class PlatformContentClient {
  async read(
    userId: string,
    url: string,
    signal?: AbortSignal,
  ): Promise<PlatformContentOutcome | null> {
    const raw = await readPlatformContent(
      {
        userId,
        url,
        timeoutMs: PLATFORM_CONTENT_LINK_TIMEOUT_MS,
        serviceTimeoutMs: PLATFORM_CONTENT_SERVICE_TIMEOUT_MS,
      },
      signal,
    );
    return parsePlatformContentOutcome(raw);
  }
}
