import { type Expression } from '@prisma/orm-family-sql/relational-core/expression';
import type {
  ClientSurface,
  ModelCostRates,
  PaygLedgerEntryView,
  PaygSurface,
} from '@claw/shared-types';
import type { clampOutputTokensToBalance } from '@claw/shared-utilities';

import type { CreditLedgerKind, UserCreditWallet } from '../../../generated/prisma';
import type { PrismaSession } from '../../../generated/prisma/client';
import type {
  CREDIT_FIXED_PRICE_MIXED,
  CREDIT_FIXED_PRICE_NOT_ALLOWED,
  CREDIT_FIXED_PRICE_REQUIRED,
} from '../constants/credit.constants';

/** A balance moved relative to what is stored, never set to a value read earlier. */
export type CreditWalletDelta = { increment: bigint } | { decrement: bigint };

/** What one movement does to the wallet row: balances move by a delta, the period stamp is set. */
export type CreditWalletUpdate = {
  grantMicroUsd?: CreditWalletDelta;
  purchasedMicroUsd?: CreditWalletDelta;
  reservedMicroUsd?: CreditWalletDelta;
  lifetimeGrantedMicroUsd?: CreditWalletDelta;
  lifetimePurchasedMicroUsd?: CreditWalletDelta;
  lifetimeConsumedMicroUsd?: CreditWalletDelta;
  periodGrantMicroUsd?: bigint;
  periodGrantPriceVersionId?: string | null;
  periodGrantPlanId?: string | null;
  periodGrantPercentBps?: number | null;
  periodKey?: string;
  grantResetsAt?: Date;
  paidPeriodStartAt?: Date | null;
};

/**
 * A model's price as auth-service sees it, after the routing-service lookup.
 *
 * `isPriced` is carried separately from the rates and is NOT the same question
 * as "are the rates zero". A model can legitimately cost nothing (local
 * compute the user owns) and a model can be unknown to the registry — those are
 * opposite outcomes for a metered provider, and collapsing them is how an
 * unpriced frontier model becomes free.
 */
export type PaygRateSnapshot = {
  rates: ModelCostRates;
  isPriced: boolean;
  /** Set when the registry answered from the LOCAL-compute zero-rate fallback. */
  isLocalComputeFallback: boolean;
  /** Set when the rates are a stand-in for an unpriced model (the provider's dearest rate). */
  isFallbackRate: boolean;
};

/**
 * Whether one (provider, model) pair spends real money, and why.
 *
 * `reason` is only meaningful when `isPayg` is false — it is what the internal
 * contract returns as `{ metered: false, reason }`, and the caller renders a
 * different UI for "your model is local" than for "billing is switched off".
 */
export type PaygClassification =
  | { isPayg: true; rate: PaygRateSnapshot }
  | { isPayg: false; reason: 'NOT_PAYG' | 'METERING_DISABLED' | 'ADMIN_BYPASS' };

/** Everything the reservation gate needs about one request. */
export type CreditReserveInput = {
  userId: string;
  requestId: string;
  /** Set when the id names one piece of stored work: once it has been charged, no further hold. */
  oncePerRequestId?: boolean;
  provider: string;
  model: string;
  surface: PaygSurface;
  workflow: string | null;
  promptTokens: number;
  cachedPromptTokens: number;
  /** Most of the prompt that could be billed as a cache write; absent means zero (F093). */
  cacheWritePromptTokens?: number;
  audioPromptTokens?: number;
  requestedMaxOutputTokens: number;
  /** Expected per-unit quantities; absent means zero. Sizes the hold. */
  imageUnits?: number;
  audioSeconds?: number;
  ttsCharacters?: number;
  videoSeconds?: number;
  /** Set only for a Threads call: its job budget, which also bounds the hold. */
  threadJobBudgetId?: string;
  /** The caller's stated price, only for a FIXED_PRICE_SURFACES call. Held exactly. */
  fixedCostMicroUsd?: number;
  /** EXPECTED vendor tool fees in micro-USD, all of them: money in the hold and the limit, never tokens. */
  toolCostMicroUsd?: number;
  /** Which app asked. Analytics only; absent = unknown. */
  clientKind?: ClientSurface;
};

/** The coded 400 a fixed-price contract violation answers with (`credit-fixed-price.utility.ts`). */
export type CreditFixedPriceViolation =
  | typeof CREDIT_FIXED_PRICE_NOT_ALLOWED
  | typeof CREDIT_FIXED_PRICE_REQUIRED
  | typeof CREDIT_FIXED_PRICE_MIXED;

export type CreditFinalizeInput = {
  reservationId: string;
  promptTokens: number;
  completionTokens: number;
  cachedPromptTokens: number;
  /** Prompt tokens the provider wrote into its cache; absent means zero (F093). */
  cacheCreationPromptTokens?: number;
  audioPromptTokens?: number;
  /** Cached audio, part of both the cached and the audio count; absent means zero. */
  cachedAudioPromptTokens?: number;
  reasoningTokens: number;
  toolCalls: number;
  searchCalls: number;
  /** Vendor code runs; absent means zero. */
  codeRuns?: number;
  /** Measured per-unit quantities; absent means zero. */
  imageUnits?: number;
  audioSeconds?: number;
  ttsCharacters?: number;
  videoSeconds?: number;
  /** The caller's stated price for a fixed-price reservation; settles at min(this, held). */
  fixedCostMicroUsd?: number;
  /** Vendor tool fees in micro-USD that `searchCalls` and `codeRuns` do not already price: a fee is sent one way. */
  toolCostMicroUsd?: number;
};

/**
 * How an amount lands across the two buckets.
 *
 * Always produced by a pure utility rather than inline arithmetic, because the
 * ORDER is a customer commitment: debits take GRANT first so the perishable
 * half is spent before money someone paid for, and refunds return PURCHASED
 * first so cash is never handed back as an allowance that expires at month end.
 */
export type CreditBucketSplit = {
  grantMicroUsd: bigint;
  purchasedMicroUsd: bigint;
};

/** The durable half of a reservation, written in one transaction with its ledger row. */
export type CreditReservationWrite = {
  userId: string;
  walletId: string;
  reservationId: string;
  requestId: string;
  provider: string;
  model: string;
  surface: PaygSurface;
  workflow: string | null;
  split: CreditBucketSplit;
};

/** A ledger row about to be appended. `amountMicroUsd` is signed. */
/**
 * Everything a ledger row carries EXCEPT what it is and how much it moved.
 *
 * Split out so the two variable fields can be composed on rather than
 * `Omit`-ed off. `Omit<CreditLedgerDraft, 'kind' | 'amountMicroUsd'>` reads the
 * same but spells the property names as a string-literal union, which the
 * no-restricted-syntax rule rejects — and which would silently stop matching if
 * either field were ever renamed.
 */
export type CreditLedgerAttribution = {
  userId: string;
  walletId: string;
  grantDeltaMicroUsd: bigint;
  purchasedDeltaMicroUsd: bigint;
  reservationId: string | null;
  requestId: string | null;
  provider: string | null;
  model: string | null;
  surface: string | null;
  workflow: string | null;
  sourceEventId: string | null;
  actorUserId: string | null;
  reason: string | null;
};

/** A complete ledger row: what moved, how much, and everything about it. */
export type CreditLedgerDraft = CreditLedgerAttribution & {
  kind: CreditLedgerKind;
  amountMicroUsd: bigint;
};

/**
 * One wallet update paired with the ledger row that explains it.
 *
 * Always applied together and in order, because `balanceAfterMicroUsd` is
 * filled in from the row the update RETURNS — a running balance computed from a
 * pre-read wallet would be wrong the moment two requests settle at once, and a
 * ledger a customer cannot re-add is not an audit trail.
 */
/**
 * A state change that must land in the SAME database transaction as the wallet movement that goes with it
 * (a hold going RESERVED -> FINALIZED or RELEASED). Returns how many rows it changed: 0 means another actor got
 * there first, and the movement is then not applied at all.
 */
export type CreditStateGate = (tx: PrismaSession) => Promise<number>;

export type CreditMovementStep = {
  walletUpdate: CreditWalletUpdate;
  ledger: CreditLedgerDraft;
};

/** The wallet plus the derived figures every caller needs, computed once. */
export type CreditBalances = {
  wallet: UserCreditWallet;
  availableMicroUsd: bigint;
};

/**
 * What one finished call costs and what the user is charged for it.
 *
 * `vendorMicroUsd` is what the provider billed us (stored as `actual_cost_micro_usd`). `chargedMicroUsd`
 * is what leaves the wallet: the same figure, except on a media call (picture, song, filmed video),
 * which adds `marginBps` once (stored as `media_margin_bps` and `charged_micro_usd`).
 */
export type PricedUsage = {
  vendorMicroUsd: bigint;
  chargedMicroUsd: bigint;
  marginBps: number | null;
  isMediaCall: boolean;
  /** True when no price was known and the whole hold (or expected cost) stands in for it. */
  isStandIn?: boolean;
};

/** What a settlement actually moved, so the caller can decide whether to warn. */
export type CreditSettlement = {
  chargedMicroUsd: bigint;
  refundedMicroUsd: bigint;
  availableAfterMicroUsd: bigint;
  periodGrantMicroUsd: bigint;
};

/**
 * What a top-up reversal actually moved.
 *
 * `shortfallMicroUsd` is the part of the reversal the wallet could NOT cover
 * because the credit had already been spent. It is recorded rather than
 * borrowed: spent credit is consumed irreversibly and is not refundable, and a
 * negative wallet would be the platform lending money to settle a chargeback
 * (ADR-083 edge case E5).
 */
export type CreditTopupReversalOutcome = {
  wallet: UserCreditWallet;
  reversedMicroUsd: bigint;
  shortfallMicroUsd: bigint;
};

/**
 * What the credit inbox did with one `billing.credit.*` envelope.
 *
 * `REVERSAL_CLAMPED` is an APPLIED outcome, not a failure: the reversal landed
 * for everything the wallet still held. Reporting it as failed would make the
 * reconciliation sweep retry a reversal that has already been applied as fully
 * as it ever can be.
 */
export type CreditInboxOutcome =
  | 'APPLIED'
  | 'REVERSAL_CLAMPED'
  | 'DUPLICATE'
  | 'REJECTED_SCHEMA'
  | 'REJECTED_PRODUCER'
  | 'REJECTED_VERSION';

/** One page of the user-facing ledger. */
export type CreditLedgerPageQuery = {
  userId: string;
  cursor: string | null;
  limit: number;
};

/** An operator adjustment. Both `actorUserId` and `reason` are mandatory. */
export type CreditAdjustmentInput = {
  userId: string;
  amountMicroUsd: bigint;
  reason: string;
  actorUserId: string;
};

/**
 * One page of the account ledger.
 *
 * `nextCursor` is `null` when this is the last page. It is an opaque row id, not
 * an offset: the ledger grows while a user reads it, and an offset would repeat
 * or skip a row every time a request settled mid-scroll.
 */
export type CreditLedgerPage = {
  entries: PaygLedgerEntryView[];
  nextCursor: string | null;
};

/**
 * One calendar month of settled spend, straight off the GROUP BY.
 *
 * `consumedMicroUsd` is already NEGATED into a positive figure by the query.
 * CONSUMPTION rows are written with a negative `amountMicroUsd` (spend leaves
 * the wallet), and an operator panel that renders "-$4.10 consumed" reads as a
 * refund. Both figures arrive as `bigint` because Postgres returns `SUM` and
 * `COUNT` over int8 as int8.
 */
export type CreditMonthConsumptionRow = {
  /** UTC `YYYY-MM`, from `to_char(occurred_at, 'YYYY-MM')`. */
  monthKey: string;
  consumedMicroUsd: bigint;
  entryCount: bigint;
};

/** The unique key of one free-allowance counter row (ADR-142). */
export type CreditFreeAllowanceCounterKey = {
  userId: string;
  /** Upper-cased provider, e.g. GROK. */
  provider: string;
  /** UTC `YYYY-MM`. */
  periodKey: string;
};

/**
 * What the plan lets a user take on the free allowance, resolved once per
 * request. `limit` is `null` for unlimited; the resolver returns no policy at all
 * for a disabled (0) allowance.
 */
export type CreditFreeAllowancePolicy = {
  limit: number | null;
  /** Most one free request may cost the platform. See computeFreeRequestCeilingMicroUsd. */
  requestCeilingMicroUsd: bigint;
  /** The month's provider-cost meter, micro-USD. `null` = no meter, the count alone (ADR-162). */
  budgetMicroUsd: bigint | null;
  /** Dearest model covered: output price, micro-USD per million tokens. `null` = no limit (ADR-162). */
  maxModelOutputMicroUsd: bigint | null;
};

/** A request that took a free-allowance slot, and the ceiling it was clamped to. */
export type CreditFreeAllowanceAdmission = {
  counter: CreditFreeAllowanceCounterKey;
  /** False for a count-waived call (a Thread): it took no slot, so a give-back returns none. */
  countsSlot: boolean;
  maxOutputTokens: number;
  clamped: boolean;
  /** Worst-case platform cost of this one request, integer micro-USD. */
  worstCaseCostMicroUsd: bigint;
};

/** A free request's output ceiling once it is known to fit. */
export type CreditFreeAllowanceAffordableClamp = Extract<
  ReturnType<typeof clampOutputTokensToBalance>,
  { status: 'AFFORDABLE' }
>;

/**
 * The outcome of asking for one free-allowance slot. The refusals are told apart
 * because they lead to different answers: SPENT is the plan's monthly cap
 * (`PAYG_FREE_ALLOWANCE_EXHAUSTED`), PROMPT_TOO_LARGE is the per-request ceiling,
 * INELIGIBLE is a per-unit surface the wallet must decide.
 */
export type CreditFreeAllowanceAttempt =
  | { status: 'ADMITTED'; admission: CreditFreeAllowanceAdmission }
  | { status: 'INELIGIBLE' }
  | { status: 'PROMPT_TOO_LARGE' }
  | { status: 'SPENT'; limit: number }
  | { status: 'MODEL_NOT_COVERED' };

/** Whether a free request fits, and the ceiling it was clamped to (`null` = priced nothing). */
export type CreditFreeAllowanceSizing =
  | { refusal: CreditFreeAllowanceAttempt }
  | { refusal: null; ceiling: CreditFreeAllowanceAffordableClamp | null };

/** What a plan grants per period, with the plan and share rate it was computed from. */
export type PlanPeriodGrant = {
  priceVersionId: string | null;
  amountMicroUsd: bigint;
  planId: string | null;
  percentBps: number | null;
};

/** A paid month's grant; `changedPlan` when its subscription has been on more than one plan. */
export type PaidPeriodGrant = PlanPeriodGrant & { changedPlan: boolean };

/** What the token window check reads of a call. */
export type TokenWindowCall = Pick<
  CreditReserveInput,
  'userId' | 'provider' | 'surface' | 'promptTokens' | 'requestedMaxOutputTokens'
>;

/** A bigint column expression, as the client's `fns` answer it. */
export type Int8Expression = Expression<{ codecId: 'pg/int8@1'; nullable: false }>;
