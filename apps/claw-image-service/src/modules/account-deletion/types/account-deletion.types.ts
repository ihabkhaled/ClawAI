export type PurgeOutcome = {
  removed: number;
  /** True when the batch cap was reached with rows possibly left; the handler must fail and retry. */
  exhausted: boolean;
};

export type AccountDeletionCounts = {
  images: PurgeOutcome;
  videos: PurgeOutcome;
  audios: PurgeOutcome;
};
