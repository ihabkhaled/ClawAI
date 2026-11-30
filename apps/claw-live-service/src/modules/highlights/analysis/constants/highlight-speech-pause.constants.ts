// Pause detection on the 16 kHz mono WAV TRANSCRIBE cuts for speech-to-text. Narration often runs
// over music, so no fixed level works: a pause is quiet next to the rest of its own chunk. Checked on
// two real videos against independent word timestamps (every sentence gap of 0.3 s or more found).

export const HIGHLIGHT_PAUSE_FRAME_MS = 20;
/** The chunk's quiet and loud levels are these percentiles of its frames. */
export const HIGHLIGHT_PAUSE_LOW_PERCENTILE = 0.1;
/** Used when a chunk has so little silence that its 10th percentile is still voice. */
export const HIGHLIGHT_PAUSE_SPARSE_PERCENTILE = 0.02;
export const HIGHLIGHT_PAUSE_SPARSE_BELOW_DB = 12;
export const HIGHLIGHT_PAUSE_HIGH_PERCENTILE = 0.9;
/** Quiet is below this share of the way from the chunk's quiet level to its loud one. */
export const HIGHLIGHT_PAUSE_LEVEL_SHARE = 0.3;
/** With less than this between the two levels nothing stands out, so no pause is claimed. */
export const HIGHLIGHT_PAUSE_MIN_RANGE_DB = 6;
/** Digital silence reads far lower; without a floor it would drag the level down with it. */
export const HIGHLIGHT_PAUSE_FLOOR_DB = -70;
/** A shorter gap is between words, not between sentences. */
export const HIGHLIGHT_PAUSE_MIN_MS = 240;
/** A single louder frame (a click) does not end a pause. */
export const HIGHLIGHT_PAUSE_MAX_BLIP_FRAMES = 1;
export const HIGHLIGHT_PAUSE_MAX_PER_CHUNK = 200;
export const HIGHLIGHT_WAV_PCM_FORMAT = 1;
export const HIGHLIGHT_WAV_BITS = 16;
export const HIGHLIGHT_PCM_FULL_SCALE = 32_768;
