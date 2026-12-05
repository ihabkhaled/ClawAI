import { HighlightErrorCode, type HighlightPolicyAddedSwitches } from '@claw/shared-types';

import { isYoutubeWatchUrl } from '../../../sources/utilities/server-pull-url.utility';
import { HighlightError } from '../errors/highlight.error';
import type { HighlightPolicyPort } from '../ports/highlight-policy.port';

/**
 * Whether a download tool may be given no YouTube reader. A policy that cannot be read blocks it:
 * the run for any other site is unaffected.
 */
export async function isHighlightYoutubeBlocked(policy?: HighlightPolicyPort): Promise<boolean> {
  const active = await policy?.active().catch(() => null);
  return !active || active.config.youtubeDownloadEnabled === false;
}

/** True when the address is a YouTube video and the policy has switched its download off (ADR-272). */
export function isHighlightYoutubeDownloadOff(
  config: Pick<HighlightPolicyAddedSwitches, 'youtubeDownloadEnabled'>,
  watchUrl: string,
): boolean {
  return config.youtubeDownloadEnabled === false && isYoutubeWatchUrl(watchUrl);
}

export function requireHighlightYoutubeDownload(
  config: Pick<HighlightPolicyAddedSwitches, 'youtubeDownloadEnabled'>,
  watchUrl: string,
): void {
  if (isHighlightYoutubeDownloadOff(config, watchUrl)) {
    throw new HighlightError(HighlightErrorCode.HIGHLIGHT_YOUTUBE_DOWNLOAD_DISABLED);
  }
}
