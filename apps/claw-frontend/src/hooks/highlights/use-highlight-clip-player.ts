import { HighlightMediaKind } from '@claw/shared-types';
import type { HighlightClipView, HighlightRenditionAspect } from '@claw/shared-types';
import { useState } from 'react';

import { HIGHLIGHT_MEDIA_RETRY_LIMIT } from '@/constants/highlight.constants';
import { useHighlightClipMedia } from '@/hooks/highlights/use-highlight-clip-media';
import { useTranslation } from '@/lib/i18n';
import type { UseHighlightClipPlayerResult } from '@/types/highlight.types';
import { readyHighlightRenditions } from '@/utilities/highlight-clip.utility';

/** The one open player: orientation, signed URLs, and one fresh URL after a playback error. */
export function useHighlightClipPlayer(clip: HighlightClipView): UseHighlightClipPlayerResult {
  const { t } = useTranslation();
  const renditions = readyHighlightRenditions(clip);
  const aspects = renditions.map((rendition) => rendition.aspect);
  const [chosen, setChosen] = useState<HighlightRenditionAspect | null>(null);
  const [failures, setFailures] = useState(0);
  const aspect = chosen ?? aspects[0] ?? null;
  const renditionId = renditions.find((rendition) => rendition.aspect === aspect)?.id ?? '';
  const video = useHighlightClipMedia(clip.id, HighlightMediaKind.VIDEO, aspect, true, renditionId);
  const captions = useHighlightClipMedia(
    clip.id,
    HighlightMediaKind.CAPTIONS,
    aspect,
    true,
    renditionId,
  );

  return {
    t,
    aspect,
    aspects,
    setAspect: (next) => {
      setFailures(0);
      setChosen(next);
    },
    videoUrl: video.url,
    captionsUrl: captions.url,
    hasError: video.isError || failures > HIGHLIGHT_MEDIA_RETRY_LIMIT,
    onMediaError: () => {
      if (failures < HIGHLIGHT_MEDIA_RETRY_LIMIT) {
        video.renew();
      }
      setFailures((count) => count + 1);
    },
  };
}
