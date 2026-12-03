import { HighlightYoutubeAccountStatus } from '@claw/shared-types';
import type { HighlightYoutubeAccountView } from '@claw/shared-types';

/** The linked channels an upload can go to right now. */
export function activeHighlightAccounts(
  accounts: readonly HighlightYoutubeAccountView[],
): HighlightYoutubeAccountView[] {
  return accounts.filter((account) => account.status === HighlightYoutubeAccountStatus.ACTIVE);
}

/** A YouTube video id as YouTube issues them; anything else never becomes an address. */
const HIGHLIGHT_YOUTUBE_VIDEO_ID_PATTERN = /^[\w-]{1,64}$/u;

/** The watch address the link check reads, or null for an id that is not one. */
export function highlightYoutubeWatchUrl(videoId: string): string | null {
  return HIGHLIGHT_YOUTUBE_VIDEO_ID_PATTERN.test(videoId)
    ? `https://www.youtube.com/watch?v=${videoId}`
    : null;
}

/** The video's page in YouTube Studio (its owner can download the original there), or null. */
export function highlightYoutubeStudioUrl(videoId: string): string | null {
  return HIGHLIGHT_YOUTUBE_VIDEO_ID_PATTERN.test(videoId)
    ? `https://studio.youtube.com/video/${videoId}/edit`
    : null;
}
