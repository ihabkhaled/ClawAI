import { type ClientSurface, type QuotaWindow } from '@claw/shared-types';
import { type QuotaRejectionWindow } from '../../../common/enums/quota-rejection-window.enum';
// The Prisma enum, not the shared-types one: the string VALUES are identical
// (so the wire payload is unchanged), but Prisma models a native enum as a
// string-literal union, which is not assignable to a TypeScript string enum.
// Using the Prisma type here keeps the whole path cast-free.
import {
  type FeatureUsageRecord,
  type FeatureUsageState,
  type PlanFeatureKey,
  type PlanFeatureWindow,
} from '../../../generated/prisma';
import { type FeatureReleaseCause } from '../enums/feature-release-cause.enum';

export type QuotaSnapshot = {
  dailyLimit: number;
  used: number;
  remaining: number;
  // Day, week and month, in that order. `limit: null` = unlimited for that
  // window, `0` = disabled; they are not interchangeable.
  windows: QuotaWindowUsage[];
};

// One enforced token window as the entitlements payload carries it.
export type QuotaWindowUsage = {
  window: QuotaWindow;
  limit: number | null;
  used: number;
};

// Plan limits for the three enforced token windows. Only DAY is required —
// weekly/monthly are null on plans that do not set them.
export type QuotaWindowLimits = {
  daily: number;
  weekly: number | null;
  monthly: number | null;
};

/** What the token hold of a long job is checked against. A `null` ceiling is no money limit. */
export type JobHoldLimits = {
  dailyLimit: number;
  providerCostCeilingMicroUsd: bigint | null;
  /** The user's bought credit pays past the day window. */
  boughtCreditContinues?: boolean;
};

export type ReserveResult =
  | { ok: true; reservationId: string; estimate: number }
  | {
      ok: false;
      reason: 'QUOTA_EXCEEDED';
      /** Set when the month's usage limit refused, not a token window. Absent otherwise. */
      providerCostReached?: true;
      snapshot: QuotaSnapshot;
    };

export type FinalizeInput = {
  userId: string;
  planId: string | null;
  reservationId: string;
  estimate: number;
  /** The token hold to settle; its own estimate, day, week and month are then used. */
  holdId?: string | undefined;
  actualTotalTokens: number;
  inputTokens: number;
  outputTokens: number;
  /** Part of `inputTokens`. */
  cachedTokens?: number | undefined;
  /** Part of `inputTokens`. */
  cacheWriteTokens?: number | undefined;
  reasoningTokens?: number | undefined;
  /** What the provider charged us for this call; absent when the model has no usable price. */
  costMicroUsd?: bigint | undefined;
  provider: string;
  model: string;
  // Credit holds that already recorded this call (see finalizeQuotaSchema).
  settledReservationIds?: readonly string[] | undefined;
  // Which app made the call. Analytics only; absent = unknown.
  clientKind?: ClientSurface | undefined;
  /** The call belongs to a file try (ADR-319): what is counted is kept, so a refund can give back exactly it. */
  chargeId?: string | undefined;
};

/** A token reservation as Redis keeps it: what was taken, from whom, and from which periods. */
export type TokenHold = { userId: string; estimate: number; reservedAt: string };

// The plan-derived ceilings a reservation is checked against. `null` means
// unlimited and `0` means disabled — they are deliberately distinct, so the
// mapping to Redis happens in exactly one place rather than at each call site.
export type QuotaLimits = {
  dailyWeightedTokens: number | null;
  weeklyWeightedTokens: number | null;
  monthlyWeightedTokens: number | null;
  monthlyProviderCostMicroUsd: bigint | null;
  maxConcurrentRequests: number | null;
  dailyChats: number | null;
  dailyMessages: number | null;
  // PAYG credit ceilings (ADR-080). NOT plan-derived like the six above: these
  // are the wallet's CURRENT bucket balances, read from Postgres per request,
  // because a balance moves with every top-up and every settlement while a plan
  // limit only moves when an administrator edits the plan.
  creditGrantMicroUsd: bigint | null;
  creditPurchasedMicroUsd: bigint | null;
};

export type WeightedReservationInput = {
  userId: string;
  planId: string | null;
  requestId: string;
  provider: string;
  model: string;
  workflow: string | null;
  // Which app made the call. Analytics only; never an input to a window or a price.
  clientKind?: ClientSurface | undefined;
  // Cost-normalized estimate: 1,000,000 weighted tokens == $1.00.
  estimatedWeightedTokens: number;
  estimatedCostMicroUsd: bigint;
  // Product-limit consumption this request represents.
  chatsDelta: number;
  messagesDelta: number;
  // Concurrency slots this reservation takes. 1 for an ordinary request; 0 for
  // a PAYG credit hold, which is taken AROUND a request the quota path will
  // (once wired) already have counted — incrementing twice would halve every
  // plan's effective concurrency.
  concurrencyDelta: number;
  billingPeriodKey: string | null;
  // True when this request is metered against the PAYG wallet. The two credit
  // amounts are the hold's split across the buckets, taken GRANT first, and are
  // both 0 for a request that is not metered.
  isPayg: boolean;
  creditGrantMicroUsd: bigint;
  creditPurchasedMicroUsd: bigint;
  // True when the platform absorbs this call on the plan's free allowance
  // (ADR-142): both credit amounts are 0 and no wallet hold exists. Absent
  // reads as false.
  isFreeAllowance?: boolean;
};

// UTC bucket identifiers a reservation is charged against, resolved once per
// request so every window agrees on the same instant.
export type QuotaPeriodKeys = {
  /** The paid month a credit grant hold belongs to; absent = the calendar month. */
  creditPeriodKey?: string;
  dayKey: string;
  weekKey: string;
  monthKey: string;
};

// Lifetimes (seconds) given to a counter when it is first created, read from
// the settings registry once per reserve (`auth.concurrencySlotTtlSeconds`,
// `auth.creditHoldTtlSeconds`).
export type QuotaCounterTtls = {
  /** Lifetime of the grant hold counter; absent = to the end of the calendar month. */
  creditGrantSeconds?: number;
  concurrencySlotSeconds: number;
  creditHoldSeconds: number;
};

export type WeightedReserveResult =
  | { ok: true; reservationId: string; estimatedWeightedTokens: number }
  | {
      ok: false;
      window: QuotaRejectionWindow;
      current: number;
      limit: number;
    };

// One settled request on the legacy reserve/finalize path, written to the
// weighted ledger purely so usage attribution has rows to group. Weight is 1:1
// with raw tokens there, matching the legacy window counters.
export type SettledUsageInput = {
  userId: string;
  planId: string | null;
  provider: string;
  model: string;
  rawInputTokens: number;
  rawCachedTokens?: number | undefined;
  rawCacheWriteTokens?: number | undefined;
  rawReasoningTokens?: number | undefined;
  rawOutputTokens: number;
  weightedTokens: number;
  actualCostMicroUsd?: bigint | undefined;
  clientKind?: ClientSurface | undefined;
  dayKey: string;
  weekKey: string;
  monthKey: string;
};

export type WeightedFinalizeInput = {
  reservationId: string;
  rawInputTokens: number;
  rawCachedTokens: number;
  // F093: prompt tokens written into the provider's cache. Defaulted to 0 so a
  // finalize that predates the column still validates.
  rawCacheWriteTokens?: number;
  rawReasoningTokens: number;
  rawOutputTokens: number;
  toolCallCount: number;
  actualWeightedTokens: number;
  // actualCostMicroUsd is the VENDOR cost. A media call also keeps the margin applied and the amount charged.
  mediaMarginBps?: number | null;
  chargedMicroUsd?: bigint | null;
  actualCostMicroUsd: bigint;
};

// Signed deltas applied to every Redis window when a reservation is reconciled
// or released. Positive charges, negative gives back.
//
// The two credit deltas are ALWAYS the negation of what was held, never the
// actual-minus-estimate difference the token windows use: the credit counters
// track outstanding HOLDS, and settled spend is subtracted from the wallet in
// Postgres instead. Reconciling both would charge the same dollars twice.
export type QuotaAdjustmentDeltas = {
  weightedTokenDelta: number;
  costMicroUsdDelta: bigint;
  concurrencyDelta: number;
  chatsDelta: number;
  messagesDelta: number;
  creditGrantDelta: bigint;
  creditPurchasedDelta: bigint;
};

export type QuotaUsageSnapshot = {
  window: QuotaWindow;
  periodKey: string;
  used: number;
  // null = unlimited.
  limit: number | null;
  remaining: number | null;
};

export type FeatureAllowanceSnapshot = {
  feature: PlanFeatureKey;
  allowed: boolean;
  // null = unmetered (ENABLED) or not applicable (DISABLED).
  limit: number | null;
  used: number;
  remaining: number | null;
  window: string | null;
};

/** A hold that counts. A RELEASED one is taken again as a new hold, so it is never reported as existing. */
export type LiveHoldState = Exclude<FeatureUsageState, 'RELEASED'>;

/** Who runs the work under a hold, and until when it counts as alive without a renewal. */
export type HoldLease = { owner: string; expiresAt: Date };

/** How a hold is settled: `reason` when the work did not fail, `leaseOwner` when only that run may settle it. */
export type HoldSettlement = {
  reason?: FeatureReleaseCause | undefined;
  /** How the try ended (`FILE_TRY_END_CODES`): decides whether the model tokens of the try are given back. */
  code?: string | undefined;
  leaseOwner?: string | undefined;
};

/** Present only when the caller asked for a lease. */
export type FeatureReserveInput = {
  userId: string;
  planId: string | null;
  feature: PlanFeatureKey;
  requestId: string;
  billingPeriodKey: string | null;
  /** Names the run that takes the hold; without it the hold has no lease. */
  leaseOwner?: string | undefined;
};

export type HoldLeaseAnswer = {
  /** The run that had this hold died; the caller has it now. */
  takenOver?: true;
  /** Seconds until the hold can be taken over unless it is renewed; null when nobody can tell. */
  leaseSeconds?: number | null;
};

/** A hold this call took or found: `existing` names what it found. */
export type HeldFeature = { existing: LiveHoldState | null; takenOver?: true };

export type FeatureReservationResult =
  // `existing`: the state this requestId was already in; null or absent for a new hold.
  | ({ ok: true; reservationId: string; existing?: LiveHoldState | null } & HoldLeaseAnswer)
  | {
      ok: false;
      reason: 'FEATURE_DISABLED' | 'FEATURE_TRIAL_EXHAUSTED';
      used: number;
      limit: number;
      /** Set when the cap is not the plan's: HOUR for too many failed files. */
      window?: string;
    };

// What the repository's capped reservation reports: the row now holding the run,
// or the count that stopped it. A refusal is a value, never a throw.
export type FeatureCapReservation =
  { held: true; record: FeatureUsageRecord } | { held: false; used: number };

/** The run a reservation writes. */
export type FeatureHoldInput = {
  userId: string;
  planId: string | null;
  feature: PlanFeatureKey;
  window: PlanFeatureWindow;
  periodKey: string;
  requestId: string;
  lease?: HoldLease | undefined;
};

/** One ceiling a new run must stay under: how many, and which of the user's runs count. */
export type FeatureCap = {
  limit: number;
  /** What the refusal names. */
  window: PlanFeatureWindow;
  where: { periodKey?: string; window?: PlanFeatureWindow; planId?: { not: null } };
};

/** A cap with how many runs already count against it. */
export type CountedFeatureCap = { cap: FeatureCap; used: number };

export type FeatureCapsReservation =
  { held: true; record: FeatureUsageRecord } | { held: false; used: number; cap: FeatureCap };

/** The two plan columns that limit Thread generation (ADR-242). null = no cap, 0 = none. */
export type ThreadAllowanceLimits = {
  maxThreadGenerationsPerMonth: number | null;
  maxThreadGenerationsLifetime: number | null;
};

export type ObservedFeatureUsageInput = {
  userId: string;
  feature: PlanFeatureKey;
  requestId: string;
};

export type ObservedFeatureSnapshotInput = {
  userId: string;
  feature: PlanFeatureKey;
};

export type TokenUsageRangeInput = {
  userId: string;
  fromDate: string;
  throughDate: string;
};

/**
 * Every figure on the per-day token ledger, summed over a date range.
 *
 * `sumTotalTokens` answers the quota question and deliberately reads one
 * column; this answers the operator question, where the input/output split and
 * the request count are the whole point of opening the panel.
 */
export type TokenUsageBreakdown = {
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  requestCount: number;
  /** Already taken off the figures above: the tokens given back for file tries that failed on our side. */
  refundedTokens: number;
};

/** The refused half of {@link FeatureReservationDecision}: what stopped the run and how much is used. */
export type FeatureReservationRefusal = {
  allowed: false;
  reason: Extract<FeatureReservationResult, { ok: false }>['reason'];
  used: number;
  limit: number;
  window: string | null;
};

/**
 * The answer to "may this user start one more run?" (F3d, ADR-110).
 * `reservationId` is null for an unmetered caller (admin, no plan), which has
 * nothing to settle.
 */
export type FeatureReservationDecision =
  | ({
      allowed: true;
      reservationId: string | null;
      /** RESERVED: this requestId is already running. CONSUMED: it already delivered. */
      existing?: LiveHoldState | null;
    } & HoldLeaseAnswer)
  | FeatureReservationRefusal;

/** The prompt of one settled call split into disjoint slices: fresh, cache read, cache write. */
export type SettledPromptSlices = {
  freshTokens: number;
  cachedTokens: number;
  cacheWriteTokens: number;
};

/** The fields a settled call needs to be priced (record only). */
export type SettledUsagePriceInput = Pick<
  FinalizeInput,
  | 'provider'
  | 'model'
  | 'inputTokens'
  | 'outputTokens'
  | 'cachedTokens'
  | 'cacheWriteTokens'
  | 'reasoningTokens'
>;

/** One platform-paid call reported after it happened (REQ-QUOTA-001). */
export type PlatformCostRow = {
  userId: string;
  requestId: string;
  provider: string;
  model: string;
  surface: string;
  costMicroUsd: bigint;
  occurredAt: Date;
};

/** One claim on the hourly file-try refund limit: a place was taken, the turn had one, or none is left. */
export type TryRefundPlace = 'claimed' | 'known' | 'over';
