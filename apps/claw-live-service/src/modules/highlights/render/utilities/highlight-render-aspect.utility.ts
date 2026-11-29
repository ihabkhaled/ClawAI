import { HighlightAspect, HighlightRenditionAspect } from '@claw/shared-types';

/** The files each clip of a job gets. Portrait comes first. */
export function highlightJobAspects(aspect: HighlightAspect): HighlightRenditionAspect[] {
  if (aspect === HighlightAspect.PORTRAIT) return [HighlightRenditionAspect.PORTRAIT];
  if (aspect === HighlightAspect.LANDSCAPE) return [HighlightRenditionAspect.LANDSCAPE];
  return [HighlightRenditionAspect.PORTRAIT, HighlightRenditionAspect.LANDSCAPE];
}
