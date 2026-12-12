import { type ClientSurface, type QuotaWindow } from '@claw/shared-types';
import { type QuotaRejectionWindow } from '../../../common/enums/quota-rejection-window.enum';
// The Prisma enum, not the shared-types one: the string VALUES are identical
// (so the wire payload is unchanged), but Prisma models a native enum as a
// string-literal union, which is not assignable to a TypeScript string enum.
// Using the Prisma type here keeps the whole path cast-free.
import {
  type FeatureUsageRecord,
  type PlanFeatureKey,
  type PlanFeatureWindow,
} from '../../../generated/prisma';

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

export type ReserveResult =
  | { ok: true; reservationId: string; estimate: number }
  | { ok: false; reason: 'QUOTA_EXCEEDED'; snapshot: QuotaSnapshot };

export type FinalizeInput = {
  userId: string;
  planId: string | null;
  reservationId: string;
  estimate: number;
  actualTotalTokens: number;
  inputTokens: number;
  outputTokens: number;
  provider: string;
  model: string;
  // Credit holds that already recorded this call (see finalizeQuotaSchema).
  settledReservationIds?: readonly string[] | undefined;
  // Which app made the call. Analytics only; absent = unknown.
  clientKind?: ClientSurface | undefined;
};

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
  dayKey: string;
  weekKey: string;
  monthKey: string;
};

// Lifetimes (seconds) given to a counter when it is first created, read from
// the settings registry once per reserve (`auth.concurrencySlotTtlSeconds`,
// `auth.creditHoldTtlSeconds`).
export type QuotaCounterTtls = {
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
  rawOutputTokens: number;
  weightedTokens: number;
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

export type FeatureReservationResult =
  | { ok: true; reservationId: string }
  | {
      ok: false;
      reason: 'FEATURE_DISABLED' | 'FEATURE_TRIAL_EXHAUSTED';
      used: number;
      limit: number;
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
  { allowed: true; reservationId: string | null } | FeatureReservationRefusal;
