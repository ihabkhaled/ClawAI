import type { HighlightCallSize, HighlightModelRate } from '../types/highlight-pricing.types';

/**
 * A model's published price and the most one call can cost. Provided by billing under
 * HIGHLIGHT_CALL_PRICING_PORT.
 */
export type HighlightCallPricingPort = {
  /** Null when routing-service cannot be asked. Unknown is never free. */
  rateFor(provider: string, model: string): Promise<HighlightModelRate | null>;
  /** Reads many rates at once, so the `rateFor` calls that follow need no request each. */
  primeRates?(
    models: ReadonlyArray<{ readonly provider: string; readonly model: string }>,
  ): Promise<void>;
  /** The most a call of this size can cost at these rates, in micro-USD. */
  maxCallMicroUsd(rate: HighlightModelRate, size: HighlightCallSize): bigint;
};
