import type { HighlightRenditionAspect } from '@claw/shared-types';

import type { HighlightCaptionDocument } from '../types/highlight-caption.types';
import type { HighlightCaptionFiles, HighlightFrameSize } from '../types/highlight-render.types';
import { highlightAssDocument, highlightSrtDocument } from './highlight-caption-ass.utility';
import { highlightCaptionCues } from './highlight-caption-timing.utility';

/** The burned ASS track and the SubRip download: the same cues, wrapped for this shape. */
export function highlightCaptionFiles(
  captions: HighlightCaptionDocument,
  aspect: HighlightRenditionAspect,
  frame: HighlightFrameSize,
): HighlightCaptionFiles {
  const cues = highlightCaptionCues(captions.cues, captions.language, aspect);
  if (cues.length === 0) return { assDocument: null, srtDocument: null };
  return {
    assDocument: highlightAssDocument({ cues, language: captions.language, aspect, frame }),
    srtDocument: highlightSrtDocument(cues),
  };
}
