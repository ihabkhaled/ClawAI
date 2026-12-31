/**
 * Shapes of the Deep research price rule where a job is paid from credit up to an accepted limit.
 * No released image runs that rule yet. Amounts are whole micro-USD at the price the customer pays. No
 * shape here carries the service margin or what a vendor charged; only auth-service holds those and it
 * computes every amount.
 */
import type {
  DeepResearchEligibilityReason,
  DeepResearchPauseReason,
  DeepResearchPauseState,
  DeepResearchPaymentMode,
  DeepResearchPriceLineKey,
  DeepResearchPricePhase,
  DeepResearchPricePolicyVersion,
} from '../enums/deep-research-pricing.enum';

/** One priced part of a quote. The lines of a quote never add up to more than the accepted limit. */
export type DeepResearchQuoteLine = {
  key: DeepResearchPriceLineKey;
  priceMicroUsd: number;
  /** Units of work (languages, videos, passes) this line plans. */
  plannedUnits: number;
};

/** What a person reads before paying. Safe for a public page. */
export type DeepResearchPublicTerms = {
  /** From this share of an option's price used, the option counts as a good result. Basis points. */
  optionRefundThresholdBps: number;
  /** Above this share of its price used, the job itself or an option is charged its full price. Basis points. */
  optionFullPriceBps: number;
  pricePhase: DeepResearchPricePhase;
  /** Changes when the text, either share or the phase changes. */
  version: string;
  /** ISO 8601. */
  inForceSince: string;
};

/** The limits a person may accept for one job. */
export type DeepResearchLimitRange = {
  minMicroUsd: number;
  maxMicroUsd: number;
  suggestedMicroUsd: number;
};

export type DeepResearchEligibility = {
  canStart: boolean;
  reason: DeepResearchEligibilityReason | null;
  /** Null when `canStart` is false. */
  paymentMode: DeepResearchPaymentMode | null;
  creditAvailableMicroUsd: number;
};

/** What is offered before the person accepts a limit. Reading it takes and writes nothing. */
export type DeepResearchQuote = {
  policyVersion: DeepResearchPricePolicyVersion;
  /** The options that can be added, at their current price. Each one is paid inside the accepted limit. */
  options: DeepResearchQuoteLine[];
  /**
   * The limits this person can accept now, without options: never above their credit or what is left of today's
   * limit. Adding options raises `minMicroUsd` by their prices.
   */
  limit: DeepResearchLimitRange;
  creditAvailableMicroUsd: number;
  /** Days a report of a job started now is kept: 0 = never deleted; null = the platform-wide number. */
  retentionDays?: number | null;
};

/** The answer to a quote request. Both null: the person is not paying under this rule (off, or an administrator). */
export type DeepResearchQuoteAnswer = {
  quote: DeepResearchQuote | null;
  /** Why no quote can be given. */
  reason: DeepResearchEligibilityReason | null;
};

/**
 * The most one option of a job may spend on searching, reading and writing. Internal: it passes between services
 * only and must not reach a customer answer.
 */
export type DeepResearchOptionCap = {
  key: DeepResearchPriceLineKey;
  maxCostMicroUsd: number;
};

/**
 * What one job was accepted under, copied at the start and never read again from settings. It passes between
 * services only: `maxCostMicroUsd` must not reach a customer answer.
 */
export type DeepResearchFrozenTerms = {
  /** A plain number: a reader may meet a version it does not implement, and must then leave the job alone. */
  policyVersion: number;
  acceptedLimitMicroUsd: number;
  secondLimitMicroUsd: number | null;
  /** The most the job may spend on searching, reading and writing. */
  maxCostMicroUsd: number;
  /** Set aside inside `maxCostMicroUsd` for writing the report, before the first search. */
  reportReserveMicroUsd: number;
  priceTableSnapshotId: string;
  lines: DeepResearchQuoteLine[];
  optionRefundThresholdBps: number;
  optionFullPriceBps: number;
  successCoverageBps: number;
  termsVersion: string;
  /** Null = the older global rule; 0 = no automatic expiry. */
  retentionDays: number | null;
};

/** One line while a job runs or after it ends. */
export type DeepResearchMoneyLine = {
  key: DeepResearchPriceLineKey;
  priceMicroUsd: number;
  /** The price of the work used so far. */
  usedMicroUsd: number;
  plannedUnits: number;
  doneUnits: number;
  /** True once the line is past the full-price share: its whole price is charged, delivered or cancelled. */
  chargedInFull: boolean;
};

/** The end of a job's money. The two amounts add up to what was accepted, top-ups included. */
export type DeepResearchMoneyOutcome = {
  chargedMicroUsd: number;
  returnedMicroUsd: number;
};

/** What the owner of a job sees about its money. */
export type DeepResearchMoneyView = {
  limitMicroUsd: number;
  usedMicroUsd: number;
  /** Set aside for work that is in flight or for writing the report. */
  heldMicroUsd: number;
  leftMicroUsd: number;
  lines: DeepResearchMoneyLine[];
  /** Null until the job is settled. */
  final: DeepResearchMoneyOutcome | null;
  /** What can be added to a running job now; absent or null when nothing can. */
  topUp?: DeepResearchTopUpRange | null;
  /**
   * What a cancel by the owner would cost and return now, by the same rule that settles it. Calls still in flight can
   * add to it. Only on a running job.
   */
  cancelNow?: DeepResearchMoneyOutcome | null;
};

export type DeepResearchTopUpRange = {
  minMicroUsd: number;
  maxMicroUsd: number;
};

/** A paused job as its owner sees it. */
export type DeepResearchPause = {
  state: DeepResearchPauseState;
  reason: DeepResearchPauseReason;
  pauseId: string;
  /** Goes up on every change, so an answer to an older pause is refused. */
  revision: number;
  /** ISO 8601. */
  pausedAt: string;
  /** ISO 8601: after it the job finishes with what it has. Null when the pause has no deadline. */
  deadlineAt: string | null;
  /** Null unless the reason is `BUDGET_REACHED`. */
  topUp: DeepResearchTopUpRange | null;
};
