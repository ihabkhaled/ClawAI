// The one rule for how many candidates the user's picks judge. CANDIDATES keeps this many, and the
// estimate the user approves prices judge calls for exactly this many (`ceil(shortlist / 8)` for
// each pick), so the two cannot drift: a longer list would cost more calls than were quoted.

import {
  HIGHLIGHT_DEFAULT_CANDIDATES_PER_CLIP,
  HIGHLIGHT_DEFAULT_MAX_CANDIDATES,
} from '../constants/highlight-policy.constants';
import type { HighlightShortlistSettings } from '../types/highlight-policy.types';

/**
 * `max(clips, min(clips x candidatesPerClip, maxCandidates))`: five a clip up to 150 by default.
 * A job that asks for more clips than the cap still gets one candidate for each clip.
 */
export function highlightShortlistSize(
  clipCount: number,
  settings?: HighlightShortlistSettings | null,
): number {
  const perClip = settings?.candidatesPerClip ?? HIGHLIGHT_DEFAULT_CANDIDATES_PER_CLIP;
  const cap = settings?.maxCandidates ?? HIGHLIGHT_DEFAULT_MAX_CANDIDATES;
  return Math.max(clipCount, Math.min(clipCount * perClip, cap));
}
