import { PAYG_RESERVATION_TTL_MS } from '@claw/shared-constants';

import {
  VIDEO_DOWNLOAD_TIMEOUT_MS,
  VIDEO_HOLD_SAFETY_MS,
  VIDEO_STORE_TIMEOUT_MS,
} from '../constants/video-generation.constants';

/**
 * How long a job may still wait for the vendor, so that the wait, the download and the store all end before
 * the credit sweeper reclaims the hold (`PAYG_RESERVATION_TTL_MS`): a hold reclaimed mid-job is a clip the
 * user got and nobody paid for. The configured wait is cut to what is left; zero or less means no time left.
 */
export function videoWaitBudgetMs(configuredMs: number, heldForMs: number): number {
  const tailMs = VIDEO_DOWNLOAD_TIMEOUT_MS + VIDEO_STORE_TIMEOUT_MS + VIDEO_HOLD_SAFETY_MS;
  return Math.min(configuredMs, PAYG_RESERVATION_TTL_MS - tailMs - heldForMs);
}
