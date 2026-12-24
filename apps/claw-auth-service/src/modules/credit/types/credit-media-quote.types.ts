/** One priced item of a quote. UNPRICED means no usable price row: the caller must refuse, never treat it as free. */
export type CreditMediaQuoteItem =
  { status: 'PRICED'; chargeMicroUsd: number } | { status: 'UNPRICED' };

export type CreditMediaQuoteResult = {
  items: CreditMediaQuoteItem[];
  /** The sum of the priced items; only meaningful when every item is PRICED. */
  totalMicroUsd: number;
  allPriced: boolean;
};
