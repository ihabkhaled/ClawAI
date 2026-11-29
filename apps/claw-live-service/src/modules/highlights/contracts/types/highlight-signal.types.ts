/** Local signals of one second of the source. Null means "not measured", never zero. */
export type HighlightSignalSecond = {
  second: number;
  loudnessLufs: number | null;
  /** Mean frame-to-frame change. */
  motion: number | null;
  /** Scene cuts that start in this second. */
  cuts: number;
  frozen: boolean;
  black: boolean;
  silent: boolean;
  /** Share of the second with speech, 0..1. */
  speech: number | null;
};

/** HighlightSignalBucket.data: HIGHLIGHT_SIGNAL_BUCKET_SECONDS seconds. */
export type HighlightSignalBucketData = {
  startSecond: number;
  seconds: HighlightSignalSecond[];
};
