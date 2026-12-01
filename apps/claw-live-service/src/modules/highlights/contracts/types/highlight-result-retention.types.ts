/** What says whether a job's results may still be read. */
export type HighlightResultsDeadline = {
  /** Set when the job finishes; null until then. */
  clipsExpireAt: Date | null;
  /** Set once the results are gone for good. */
  resultsWipedAt: Date | null;
};
