import type { HighlightUserPurgePort } from './highlight-user-purge.port';

/**
 * TikTok publishing seen from the pipeline. Provided by tiktok under HIGHLIGHT_TIKTOK_PORT.
 * The cancels stop posts TikTok has not been asked about yet; one already sent stays on TikTok.
 * Both are idempotent.
 */
export type HighlightTiktokPort = HighlightUserPurgePort & {
  cancelForJob: (jobId: string) => Promise<void>;
  cancelForClip: (clipId: string) => Promise<void>;
};
