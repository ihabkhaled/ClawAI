import { HighlightMediaKind } from '@claw/shared-types';
import type { HighlightClipView, HighlightRenditionAspect } from '@claw/shared-types';
import { useState } from 'react';

import {
  HIGHLIGHT_MEDIA_RETRY_LIMIT,
  HIGHLIGHT_POSTER_ROOT_MARGIN,
} from '@/constants/highlight.constants';
import { useInView } from '@/hooks/common/use-in-view';
import { useHighlightClipMedia } from '@/hooks/highlights/use-highlight-clip-media';
import { useTranslation } from '@/lib/i18n';
import type { UseHighlightTiktokPreviewResult } from '@/types/highlight-tiktok.types';
import { readyHighlightRenditions } from '@/utilities/highlight-clip.utility';

/** The preview of exactly the file that would be posted: a poster first, the video on request. */
export function useHighlightTiktokPreview(
  clip: HighlightClipView,
  aspect: HighlightRenditionAspect,
  startPlaying: boolean,
): UseHighlightTiktokPreviewResult {
  const { t } = useTranslation();
  const { inViewRef, isInView } = useInView(HIGHLIGHT_POSTER_ROOT_MARGIN);
  const [asked, setAsked] = useState(false);
  const [failures, setFailures] = useState(0);
  const rendition = readyHighlightRenditions(clip).find((item) => item.aspect === aspect);
  const renditionId = rendition?.id ?? '';
  const isPlaying = startPlaying || asked;
  const poster = useHighlightClipMedia(
    clip.id,
    HighlightMediaKind.THUMBNAIL,
    rendition?.hasThumbnail === true ? aspect : null,
    isInView && !isPlaying,
    renditionId,
  );
  const video = useHighlightClipMedia(
    clip.id,
    HighlightMediaKind.VIDEO,
    aspect,
    isPlaying,
    renditionId,
  );
  const captions = useHighlightClipMedia(
    clip.id,
    HighlightMediaKind.CAPTIONS,
    aspect,
    isPlaying,
    renditionId,
  );
  return {
    t,
    posterRef: inViewRef,
    posterUrl: poster.url,
    videoUrl: video.url,
    captionsUrl: captions.url,
    isPlaying,
    hasError: video.isError || failures > HIGHLIGHT_MEDIA_RETRY_LIMIT,
    play: () => setAsked(true),
    onMediaError: () => {
      if (failures < HIGHLIGHT_MEDIA_RETRY_LIMIT) {
        video.renew();
      }
      setFailures((count) => count + 1);
    },
  };
}
