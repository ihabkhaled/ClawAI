import type { HighlightModelRate } from '../../contracts/types/highlight-pricing.types';
import type { HighlightPlatformChargeCategory } from '../../contracts/enums/highlight-platform-charge-category.enum';

/** One line of the estimate: what the fewest and the most calls cost. */
export type HighlightPlatformLine = { lowMicroUsd: bigint; highMicroUsd: bigint };

export type HighlightPlatformLines = {
  /** One web search (no price) and one text call for every selected clip. */
  research: HighlightPlatformLine;
  /** The text calls that correct a clip's captions, with the retry on an invalid reply. */
  captionCorrection: HighlightPlatformLine;
  /** The speech calls that hear every clip again. */
  clipRehear: HighlightPlatformLine;
  /** The OBSERVE requests the doubled sweep added. */
  sweep: HighlightPlatformLine;
};

/** One platform step: how many calls the estimate counts at the fewest and the most, and what one can cost at most. */
export type HighlightPlatformCallQuote = {
  perCallMicroUsd: bigint;
  lowCalls: number;
  highCalls: number;
};

export type HighlightPlatformQuote = Record<
  HighlightPlatformChargeCategory,
  HighlightPlatformCallQuote
>;

/** The user's share of one step's calls: the whole of a call, or the fraction the doubled sweep added. */
export type HighlightPlatformShare = { numerator: bigint; denominator: bigint };

/**
 * What one platform step may charge a job (ADR-303), worked out from its quote: one call's most, the
 * most all the job's calls of the step may add up to, and the share of a call's real cost that is the
 * user's.
 */
export type HighlightPlatformChargeLine = {
  /** The most one call can cost the provider at the quoted rate: a charge never passes it. */
  perCallMicroUsd: bigint;
  /** What one call reserves and holds: `perCallMicroUsd` times the share, rounded up. */
  reserveMicroUsd: bigint;
  /** What the step's charges of this job may add up to: the quote's high calls, at the share. */
  capMicroUsd: bigint;
  share: HighlightPlatformShare;
};

/** How a step finds a model's price: null when the list has none. */
export type HighlightRateLookup = (
  connector: string,
  model: string,
) => Promise<HighlightModelRate | null>;
