import type { HighlightProbeFacts } from '../../media/types/highlight-media-module.types';

/**
 * Provided in the API role only, under HIGHLIGHT_SOURCE_FACTS_FALLBACK_PORT, by source-fetch (ADR-302).
 * Asked by the link check after our own read of a YouTube link was refused.
 * Returns null when the paid service is off, out of calls, or did not answer: the caller then throws
 * its own original error. Throws HighlightError only for a definite answer about the video (live,
 * private, missing, too long, another video).
 */
export interface HighlightSourceFactsFallbackPort {
  factsFor(
    watchUrl: string,
    maxSeconds: number,
    signal?: AbortSignal,
  ): Promise<HighlightProbeFacts | null>;
}
