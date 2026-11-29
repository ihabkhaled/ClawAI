import type { ModelCostRates } from '@claw/shared-types';

/** One model's published price, as routing-service answered it. */
export type HighlightModelRate = {
  rates: ModelCostRates;
  /** False: nothing prices this model. */
  isPriced: boolean;
  /** True: the rates are the provider's dearest stand-in, not this model's own price. */
  isFallbackRate: boolean;
};

/** The size of one call, before it is made. */
export type HighlightCallSize = {
  promptChars: number;
  imageCount: number;
  maxOutputTokens: number;
};
