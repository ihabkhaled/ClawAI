// The SCAN decode: one ffmpeg process reads every frame and the audio of a range once. The filters
// report on stderr, which is parsed line by line.

/** Video analysis: scene changes and motion (scdet), black and frozen picture. */
export const HIGHLIGHT_SCAN_VIDEO_FILTERS =
  'scale=320:-2,format=yuv420p,scdet=threshold=10,blackdetect=d=0.5:pix_th=0.10,' +
  'freezedetect=n=-60dB:d=2,metadata=mode=print';
/** Audio analysis: momentary loudness (ebur128) and silent gaps. Loudness is not laughter. */
export const HIGHLIGHT_SCAN_AUDIO_FILTERS =
  'ebur128=metadata=1:framelog=verbose,ametadata=mode=print:key=lavfi.r128.M,' +
  'silencedetect=n=-35dB:d=0.7';

/**
 * ebur128's absolute gate. Digital silence reads far lower (-159 measured), which would turn any
 * sound after it into a huge loudness jump.
 */
export const HIGHLIGHT_SCAN_LOUDNESS_FLOOR_LUFS = -70;

export const HIGHLIGHT_SCAN_VIDEO_FRAME_TAG = '[Parsed_metadata_';
export const HIGHLIGHT_SCAN_AUDIO_FRAME_TAG = '[Parsed_ametadata_';
export const HIGHLIGHT_SCAN_CUT_TAG = '[scdet @';
export const HIGHLIGHT_SCAN_BLACK_TAG = '[blackdetect @';
export const HIGHLIGHT_SCAN_FREEZE_TAG = '[freezedetect @';
export const HIGHLIGHT_SCAN_SILENCE_TAG = '[silencedetect @';

/** A second counts as black, frozen or silent when at least this share of it is. */
export const HIGHLIGHT_SCAN_RANGE_SHARE = 0.5;
/** A decode that stops this far short of its range (or 0.5% of it) saw a damaged source. */
export const HIGHLIGHT_COMPLETENESS_MIN_TOLERANCE_MS = 5000;
export const HIGHLIGHT_COMPLETENESS_TOLERANCE_PER_MILLE = 5;
/** A tail shorter than this joins the last bucket instead of making one of its own. */
export const HIGHLIGHT_SCAN_MIN_TAIL_MS = 1000;
/** The longest range one scan call accepts (the source ceiling). */
export const HIGHLIGHT_SCAN_MAX_RANGE_MS = 21_600_000;
export const HIGHLIGHT_SCAN_UNIT_KEY_PREFIX = 'bucket:';
export const HIGHLIGHT_SCAN_SHEET_DIRECTORY_PREFIX = 'sheets-';
