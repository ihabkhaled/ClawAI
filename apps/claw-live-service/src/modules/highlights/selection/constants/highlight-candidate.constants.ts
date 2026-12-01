// CANDIDATES: the shortlist the user's picks judge. It is plain code over what SCAN, TRANSCRIBE and
// OBSERVE stored: no model is called, so the stage costs nothing and the approved estimate (which
// holds judge and copy calls only) stays an upper bound. Code owns every timestamp.

export const HIGHLIGHT_CANDIDATE_UNIT_PREFIX = 'window:';
export const HIGHLIGHT_CANDIDATE_MERGE_KEY = 'merge';
export const HIGHLIGHT_CANDIDATE_MERGE_PHASE = 1;
export const HIGHLIGHT_CANDIDATE_CONCURRENCY = 4;

/** One window of the source. A window owns the moments that peak in its first `step`. */
export const HIGHLIGHT_CANDIDATE_WINDOW_MS = 600_000;
export const HIGHLIGHT_CANDIDATE_STEP_MS = 540_000;
/** Read this far around a window, so a boundary near its edge still has its surroundings. */
export const HIGHLIGHT_CANDIDATE_CONTEXT_MS = 200_000;
export const HIGHLIGHT_CANDIDATE_MAX_PER_WINDOW = 20;

/** Rows one window reads at most. */
export const HIGHLIGHT_CANDIDATE_MAX_OBSERVATIONS = 400;
export const HIGHLIGHT_CANDIDATE_MAX_SPEECH_LINES = 6_000;
/** Seeds (observation events) one window clusters at most: clustering is quadratic in them. */
export const HIGHLIGHT_CANDIDATE_MAX_SEEDS = 600;

/** `highlight_observations.model_key` of the local signal detectors (written by OBSERVE). */
export const HIGHLIGHT_LOCAL_SIGNAL_MODEL_KEY = 'local:signals';

/** A model that saw the frames counts for more than a loudness or motion spike alone. */
export const HIGHLIGHT_SEED_SWEEP_WEIGHT = 1;
export const HIGHLIGHT_SEED_SIGNAL_WEIGHT = 0.6;
export const HIGHLIGHT_SCORE_PER_INTENSITY = 10;
export const HIGHLIGHT_SCORE_PER_EXTRA_SOURCE = 8;
export const HIGHLIGHT_SCORE_PER_EXTRA_SEED = 2;
export const HIGHLIGHT_SCORE_MAX_EXTRA_SEEDS = 4;
export const HIGHLIGHT_SCORE_MAX = 100;

/** Same event: this much temporal overlap (intersection over union) with the cluster's anchor. */
export const HIGHLIGHT_CLUSTER_IOU = 0.5;
/** Or peaks this close while the ranges overlap. */
export const HIGHLIGHT_CLUSTER_PEAK_GAP_MS = 4_000;
/** Or the other kind of evidence lies almost wholly inside the anchor. */
export const HIGHLIGHT_CLUSTER_CONTAINED_SHARE = 0.8;

/** Two candidates are one moment: this share of the shorter one overlaps. */
export const HIGHLIGHT_DUPLICATE_OVERLAP_SHARE = 0.3;
export const HIGHLIGHT_DUPLICATE_PAYOFF_GAP_MS = 4_000;
/** Replays and repeated stories: this much word overlap between two descriptions. */
export const HIGHLIGHT_DUPLICATE_TEXT_SIMILARITY = 0.8;
/** A shorter description says too little to call two moments the same. */
export const HIGHLIGHT_DUPLICATE_TEXT_MIN_CHARS = 40;

export const HIGHLIGHT_CANDIDATE_REASON_MAX_CHARS = 240;
export const HIGHLIGHT_CANDIDATE_MAX_EVIDENCE_ITEMS = 6;
export const HIGHLIGHT_CANDIDATE_KEY_PREFIX = 'c';
export const HIGHLIGHT_CANDIDATE_KEY_DIGITS = 2;
