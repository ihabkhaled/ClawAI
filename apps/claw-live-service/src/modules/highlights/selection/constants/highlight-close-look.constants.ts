// CANDIDATES' close look (ADR-237 amendment, 2026-12-13): once the shortlist is merged, each candidate
// gets its own small contact sheet, 8 frames evenly spaced from its start to its end. A seeing judge
// receives it for every candidate it judges, beside the sweep sheet that holds the payoff. The sweep
// sheets are one frame every half second over the whole video; this is the whole clip, and only the clip.
// The worker cuts it from the SOURCE with the guarded ffmpeg wrapper: no network, files under the job's
// work folder.

export const HIGHLIGHT_LOOK_UNIT_PREFIX = 'look:';
/** The phase after `window:N` (0) and `merge` (1): it needs the stored shortlist. */
export const HIGHLIGHT_LOOK_PHASE = 2;
/** `look-<candidate key>` is the work-folder name of one candidate's sheet (one sheet folder each). */
export const HIGHLIGHT_LOOK_DIRECTORY_PREFIX = 'look-';

/** A sweep sheet (SCAN) is 4 x 4: 16 frames, half a second apart. */
export const HIGHLIGHT_SWEEP_SHEET_FRAMES = 16;

/** 4 x 2 cells: 8 frames. The owner asked for 6 to 8. */
export const HIGHLIGHT_LOOK_FRAMES = 8;
export const HIGHLIGHT_LOOK_COLUMNS = 4;
export const HIGHLIGHT_LOOK_ROWS = 2;
/**
 * The cell sizes tried in turn: the first sheet that fits `HIGHLIGHT_LOOK_MAX_BYTES` is kept, so a
 * busy picture gets a smaller sheet instead of none.
 */
export const HIGHLIGHT_LOOK_CELL_SIZES: ReadonlyArray<{ width: number; height: number }> = [
  { width: 320, height: 180 },
  { width: 224, height: 126 },
];
// invariant(provider-limit): eight of these ride in one judge call beside eight sweep sheets of 300 KB, inside HIGHLIGHT_MODEL_MAX_TOTAL_IMAGE_BYTES.
export const HIGHLIGHT_LOOK_MAX_BYTES = 200 * 1024;
// invariant(provider-limit): the sheet tool refuses a rate under 0.04 frames a second; 8 frames over the longest clip (180 s) is 0.044.
export const HIGHLIGHT_LOOK_MIN_FPS = 0.04;
/** Candidates one `look:N` unit cuts: the size of a judge batch, so one unit feeds one batch. */
export const HIGHLIGHT_LOOK_UNIT_CANDIDATES = 8;
/** Units that cut at once: each is one short decode of the source and the worker has two CPUs. */
export const HIGHLIGHT_LOOK_CONCURRENCY = 2;
