import type { ModelCostRates } from '@claw/shared-types';

/** One model's published price, as routing-service answered it. */
export type HighlightModelRate = {
  rates: ModelCostRates;
  /** False: nothing prices this model. */
  isPriced: boolean;
  /** True: the rates are the provider's dearest stand-in, not this model's own price. */
  isFallbackRate: boolean;
};

/**
 * The price of the first model of each platform chain the estimate's platform lines use. `null` (no
 * chain entry, or it has no honest price) means the line is priced at the lead pick's rate instead.
 */
export type HighlightPlatformRates = {
  /** Clip research and caption correction (the policy's `text` chain). */
  text: HighlightModelRate | null;
  /** The sweep sheets OBSERVE views (the `vision` chain). */
  vision: HighlightModelRate | null;
  /** A clip heard again (`speechClip`, else `speech`). */
  speech: HighlightModelRate | null;
};

/** The size of one call, before it is made. */
export type HighlightCallSize = {
  promptChars: number;
  imageCount: number;
  maxOutputTokens: number;
};
