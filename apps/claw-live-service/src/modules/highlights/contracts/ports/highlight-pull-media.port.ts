import type {
  HighlightMediaRangeHeaders,
  HighlightMediaResponse,
} from '../../delivery/types/highlight-delivery.types';

/**
 * A file a third party downloads from the public media route with its own kind of signed token
 * (tiktok: the held clip TikTok pulls, ADR-314). Null when the token is not of this kind.
 */
export type HighlightPullMediaPort = {
  open: (
    token: string,
    headers: HighlightMediaRangeHeaders,
  ) => Promise<HighlightMediaResponse | null>;
};
