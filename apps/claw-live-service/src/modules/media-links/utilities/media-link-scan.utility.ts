import { setTimeout as delay } from 'node:timers/promises';

import { MediaLinkFailureCode } from '@claw/shared-types';

import { LiveScanRefusalReason } from '../../file-scan/enums/live-scan-refusal-reason.enum';
import { LiveScanRefusalError } from '../../file-scan/errors/live-scan-refusal.error';
import {
  MEDIA_LINK_SCAN_ATTEMPTS,
  MEDIA_LINK_SCAN_RETRY_MS,
} from '../constants/media-link-timing.constants';
import { MediaLinkError } from '../errors/media-link.error';

/** Rule 73: a refusal ends it; "no verdict" is asked again and, still unanswered, refuses. */
export async function passMediaLinkScan<T>(
  scan: () => Promise<T>,
  signal: AbortSignal,
): Promise<T> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await scan();
    } catch (error: unknown) {
      const reason = error instanceof LiveScanRefusalError ? error.reason : null;
      if (reason === LiveScanRefusalReason.TOO_LARGE) {
        throw new MediaLinkError(MediaLinkFailureCode.TOO_LARGE);
      }
      if (
        reason === LiveScanRefusalReason.REJECTED ||
        reason === LiveScanRefusalReason.UNSUPPORTED
      ) {
        throw new MediaLinkError(MediaLinkFailureCode.UNSAFE_FILE);
      }
      if (attempt >= MEDIA_LINK_SCAN_ATTEMPTS) {
        throw new MediaLinkError(MediaLinkFailureCode.UNAVAILABLE);
      }
      await delay(MEDIA_LINK_SCAN_RETRY_MS, undefined, { signal });
    }
  }
}
