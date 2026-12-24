// How the picks' scores become the clip list (06-selection.md, steps 7 and 9). No weak padding:
// the quality floor and the overlap rule are never relaxed, only the variety caps are.

import { HighlightModerationFlag } from '@claw/shared-types';

export const HIGHLIGHT_WEIGHT_HOOK = 0.3;
export const HIGHLIGHT_WEIGHT_PAYOFF = 0.3;
export const HIGHLIGHT_WEIGHT_STANDALONE = 0.2;
export const HIGHLIGHT_WEIGHT_CATEGORY_FIT = 0.2;

export const HIGHLIGHT_FINAL_WEIGHT_JURY = 0.65;
export const HIGHLIGHT_FINAL_WEIGHT_RAW = 0.15;
export const HIGHLIGHT_FINAL_WEIGHT_SUPPORT = 0.1;
export const HIGHLIGHT_FINAL_WEIGHT_SIGNAL = 0.1;
/** With more than this many scores the highest and lowest percentile are dropped. */
export const HIGHLIGHT_MEDIAN_MAX_JURORS = 3;

/** The absolute quality floor: the median quality, 0..1. */
export const HIGHLIGHT_MIN_RAW_QUALITY = 0.55;
export const HIGHLIGHT_AGREEMENT_MAD_SPAN = 2.5;
export const HIGHLIGHT_HIGH_AGREEMENT = 0.6;

/**
 * A candidate that starts and ends within this of the source's own edges is the whole video. A cut
 * lands on the last word and the container's length is a little longer, so the edges never match
 * to the millisecond.
 */
// invariant(math): the gap between the end of the last word and the container's end, under a second.
export const HIGHLIGHT_WHOLE_SOURCE_SLACK_MS = 1_000;

/** A penalty flag counts only when this many judges raised it. */
export const HIGHLIGHT_FLAG_QUORUM = 2;
export const HIGHLIGHT_FLAG_PENALTIES: ReadonlyMap<HighlightModerationFlag, number> = new Map([
  [HighlightModerationFlag.NEEDS_CONTEXT, 15],
  [HighlightModerationFlag.WEAK_HOOK, 8],
  [HighlightModerationFlag.AD_OR_SPONSOR, 25],
]);

/** Vision judges needed to say the frames support a clip, and rejections that drop it. */
export const HIGHLIGHT_VERIFY_MIN_VIEWERS = 2;
export const HIGHLIGHT_VERIFY_DROP_REJECTIONS = 2;

/** A suggested new edge: this many judges within this range, moving the cut no further than this. */
export const HIGHLIGHT_BETTER_EDGE_QUORUM = 2;
export const HIGHLIGHT_BETTER_EDGE_AGREEMENT_MS = 3_000;
export const HIGHLIGHT_BETTER_EDGE_MAX_MOVE_MS = 5_000;
/** Judges who must call two candidates the same moment. */
export const HIGHLIGHT_DUPLICATE_QUORUM = 2;

export const HIGHLIGHT_DIVERSITY_SIMILARITY_PENALTY = 12;
export const HIGHLIGHT_DIVERSITY_CATEGORY_PENALTY = 6;
export const HIGHLIGHT_DIVERSITY_NEAR_MS = 60_000;
export const HIGHLIGHT_DIVERSITY_NEAR_SIMILARITY = 0.4;
export const HIGHLIGHT_CATEGORY_CAP_SHARE = 0.4;
export const HIGHLIGHT_TENTH_CAP_SHARE = 0.3;
export const HIGHLIGHT_TENTH_CAP_MIN = 2;
export const HIGHLIGHT_VIDEO_PARTS = 10;

export const HIGHLIGHT_CLIP_REASON_MAX_CHARS = 600;
export const HIGHLIGHT_CLIP_MAX_EVIDENCE_ITEMS = 12;
export const HIGHLIGHT_CLIP_MAX_JURORS = 5;
