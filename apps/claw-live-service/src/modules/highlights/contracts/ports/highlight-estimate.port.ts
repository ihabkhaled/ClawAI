import type { HighlightEstimate, HighlightEstimateInput } from '../types/highlight-charge.types';

/** The price range shown before a job starts. Provided by billing under HIGHLIGHT_ESTIMATE_PORT. */
export type EstimatePort = {
  /** A range from the plan's prices and the picks' routing rates. Never exposes a rate. */
  estimate(input: HighlightEstimateInput): Promise<HighlightEstimate>;
};
