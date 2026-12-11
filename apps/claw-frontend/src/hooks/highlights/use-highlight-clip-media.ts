import {
  HighlightMediaDisposition,
  type HighlightMediaKind,
  type HighlightRenditionAspect,
} from '@claw/shared-types';
import { useQuery } from '@tanstack/react-query';

import { HIGHLIGHT_MEDIA_TOKEN_STALE_MS } from '@/constants/highlight.constants';
import { highlightRepository } from '@/repositories/highlights/highlight.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import { resolveHighlightMediaUrl } from '@/utilities/highlight-link.utility';

/**
 * A short-lived inline URL for one file of a clip. It is signed, same-origin and kept in memory only,
 * so the browser can stream and seek without loading the whole file.
 */
export function useHighlightClipMedia(
  clipId: string,
  kind: HighlightMediaKind,
  aspect: HighlightRenditionAspect | null,
  enabled: boolean,
  renditionId: string,
): { url: string | null; isError: boolean; renew: () => void } {
  const query = useQuery({
    queryKey: queryKeys.highlights.media(clipId, kind, aspect ?? '', renditionId),
    queryFn: async () => {
      if (aspect === null) {
        return null;
      }
      const token = await highlightRepository.createMediaToken(clipId, {
        kind,
        aspect,
        disposition: HighlightMediaDisposition.INLINE,
      });
      return resolveHighlightMediaUrl(token.url);
    },
    enabled: enabled && aspect !== null,
    staleTime: HIGHLIGHT_MEDIA_TOKEN_STALE_MS,
    gcTime: HIGHLIGHT_MEDIA_TOKEN_STALE_MS,
    retry: false,
    refetchOnWindowFocus: false,
  });
  const { refetch } = query;
  return { url: query.data ?? null, isError: query.isError, renew: () => void refetch() };
}
