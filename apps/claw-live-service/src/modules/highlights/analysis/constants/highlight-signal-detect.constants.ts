// The local detectors: they read the per-second measurements of every decoded frame and of the whole
// audio track. A flag says "this second stands out from its surroundings", never what happened:
// loudness is not laughter and motion is not a goal.

/** The surroundings a second is compared with: this many seconds on each side. */
export const HIGHLIGHT_DETECT_RADIUS_SECONDS = 150;
/** Fewer measured seconds than this give no honest comparison. */
export const HIGHLIGHT_DETECT_MIN_SAMPLES = 10;
/** A normal distribution's standard deviation is about this times the median absolute deviation. */
export const HIGHLIGHT_DETECT_MAD_SCALE = 1.4826;
export const HIGHLIGHT_LOUD_Z = 2;
/** Flat audio must still differ by this much (LU) to count. */
export const HIGHLIGHT_LOUD_MIN_SPREAD = 1.5;
export const HIGHLIGHT_ONSET_LOOKBACK_SECONDS = 5;
export const HIGHLIGHT_ONSET_RISE_LU = 8;
export const HIGHLIGHT_MOTION_Z = 2.5;
/** Motion has no fixed unit: the smallest spread is this share of the median. */
export const HIGHLIGHT_MOTION_MIN_SPREAD_RATIO = 0.2;
export const HIGHLIGHT_CUT_WINDOW_SECONDS = 10;
export const HIGHLIGHT_CUT_BURST = 5;
/** Flagged seconds this close become one event. */
export const HIGHLIGHT_EVENT_MERGE_GAP_SECONDS = 3;

export const HIGHLIGHT_LOCAL_TAG_LOUD = 'local-loudness-spike';
export const HIGHLIGHT_LOCAL_TAG_ONSET = 'local-sound-onset';
export const HIGHLIGHT_LOCAL_TAG_MOTION = 'local-motion-burst';
export const HIGHLIGHT_LOCAL_TAG_CUTS = 'local-cut-burst';
export const HIGHLIGHT_LOCAL_WHY = 'Measured on our server: ';
