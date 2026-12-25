import type { CreditBucket } from '../enums/credit-bucket.enum';
import type { CreditLedgerKind } from '../enums/credit-ledger-kind.enum';
import type { PaygBillingMode } from '../enums/payg-billing-mode.enum';
import type { PaygSurface } from '../enums/payg-surface.enum';

/**
 * A user's PAYG wallet as the API returns it.
 *
 * Every figure is integer micro-USD. Floating point is banned in every billing
 * path in this platform and a wallet is the most literal example of why.
 *
 * `availableMicroUsd` is deliberately NET of outstanding holds: it is the number
 * the reservation gate actually compares against, so showing the gross balance
 * would let the UI promise money the next request cannot spend.
 */
export type PaygWalletSnapshot = {
  grantMicroUsd: number;
  purchasedMicroUsd: number;
  reservedMicroUsd: number;
  /** `grant + purchased − reserved`, floored at 0. What the next request may spend. */
  availableMicroUsd: number;
  /** The plan allowance this period started with; the denominator of the usage bar. */
  periodGrantMicroUsd: number;
  /** UTC `YYYY-MM` or the billing-period key the grant is scoped to. */
  periodKey: string;
  /** When the GRANT bucket next resets. ISO-8601. */
  grantResetsAt: string;
  /** True while the account bypasses PAYG entirely (administrators). */
  adminBypass: boolean;
  /** False while the platform-wide kill switch is off; nothing is metered. */
  meteringEnabled: boolean;
  /**
   * The free credit-model requests the user's plan gives them this month, one
   * total across all credit connectors (ADR-142). Null when the plan gives none, metering is off, or the
   * account is an administrator. Optional so an older auth-service that predates
   * the field still satisfies the type.
   */
  freeAllowance?: PaygFreeAllowanceView | null;
};

/**
 * The user's free credit-model requests for the current UTC month: ONE total
 * across every credit connector (ADR-142 update 2026-10-02). `limit` and
 * `remaining` are `null` when the plan makes the allowance unlimited.
 */
export type PaygFreeAllowanceView = {
  limit: number | null;
  used: number;
  remaining: number | null;
  /** ISO instant the counter resets: the start of the next UTC month. */
  resetsAt: string;
  /**
   * The meter (ADR-162): how much of this month's free credit is used, as a whole percentage.
   * `null` when the plan has no meter. A percentage, not a price: provider cost is never shown.
   */
  meterUsedPercent: number | null;
};

/**
 * One line of the append-only credit ledger, as shown to the user.
 *
 * Deliberately omits `walletId` and any provider payload: this is rendered in
 * the account UI, and a ledger row is not a place to leak internal identifiers.
 */
export type PaygLedgerEntryView = {
  id: string;
  kind: CreditLedgerKind;
  /** Signed. Positive credits the wallet, negative debits it. */
  amountMicroUsd: number;
  grantDeltaMicroUsd: number;
  purchasedDeltaMicroUsd: number;
  /** Running balance after this row. Lets a user audit the arithmetic themselves. */
  balanceAfterMicroUsd: number;
  surface: PaygSurface | null;
  provider: string | null;
  model: string | null;
  occurredAt: string;
};

/**
 * A purchasable top-up package as the checkout UI sees it.
 *
 * `priceMinor` and `creditMicroUsd` are independent on purpose: the ratio
 * between them is the platform's margin on a top-up, and pinning it to 1:1 in
 * code would book negative gross margin the moment a gateway fee is paid. It
 * lives in the database so an operator can change it without a deploy.
 */
export type CreditPackageView = {
  id: string;
  slug: string;
  priceMinor: number;
  currency: string;
  creditMicroUsd: number;
  displayOrder: number;
  /** The immutable version the price came from. Carried into checkout. */
  versionId: string;
};

/**
 * What the reservation gate decided about one request.
 *
 * `metered: false` is the common case — a local model, a disabled kill switch,
 * or an administrator — and short-circuits before any wallet read.
 */
export type PaygReservationOutcome =
  | {
      metered: false;
      reason: 'NOT_PAYG' | 'METERING_DISABLED' | 'ADMIN_BYPASS' | 'ALREADY_CHARGED';
      /**
       * The ceiling to call the provider with — always the amount requested,
       * because an unmetered request has no balance to clamp against.
       *
       * Present so that EVERY outcome carries a ceiling and a caller can use
       * `outcome.maxOutputTokens` without first branching on `metered`. It was
       * absent once, and the client rejected the reply as malformed and failed
       * closed, which blocked every paid model on every install that had the
       * kill switch off — the default.
       */
      maxOutputTokens: number;
    }
  | {
      metered: true;
      reservationId: string;
      /** The ceiling the provider must be called with. May be below what was asked for. */
      maxOutputTokens: number;
      /** True when the ceiling was reduced to fit the balance; the user must be told. */
      clamped: boolean;
      heldMicroUsd: number;
      availableAfterMicroUsd: number;
      /**
       * True when the call was admitted on the plan's free allowance (ADR-142):
       * `heldMicroUsd` is 0 and finalize moves no money; a release gives the
       * allowance count back. Absent on an ordinary wallet hold.
       */
      freeAllowance?: boolean;
    };

/**
 * What auth-service answers to `POST internal/credit/finalize` (F108, ADR-078 addendum).
 *
 * The route used to answer 204 with no body, and every caller discarded it, so
 * this is purely additive: a client that ignores the response is unaffected.
 *
 * `settledCostMicroUsd` is PRESENT ONLY when `billingMode` is `PAYG` and the
 * settlement actually moved money. It is the amount charged to the user's
 * wallet in integer micro-USD (never a float, never a provider rate, never a
 * margin), so it can equal `0` for a free call and must be tested with
 * `!== undefined`, not truthiness. For `SUBSCRIPTION` and `UNKNOWN` the field is
 * absent by construction on the server, and a consumer must ALSO refuse to use
 * it unless it positively sees `billingMode === 'PAYG'`.
 */
export type PaygFinalizeOutcome = {
  /** False when the reservation was unknown or already settled (a replay). */
  settled: boolean;
  billingMode: PaygBillingMode;
  settledCostMicroUsd?: number;
};

/**
 * Non-token quantities a paid call is billed on, carried on the PAYG wire
 * beside the token counts.
 *
 * Every field is OPTIONAL and absent means zero, so a caller that meters only
 * tokens sends exactly what it sent before unit metering existed. Each one is
 * priced by its own `ModelCostVersion` column:
 *
 * | Field           | Rate column               | Unit                         |
 * | --------------- | ------------------------- | ---------------------------- |
 * | `imageUnits`    | `imagePerUnitMicroUsd`    | one generated image          |
 * | `audioSeconds`  | `audioPerUnitMicroUsd`    | one SECOND of input audio    |
 * | `ttsCharacters` | `ttsPerCharacterMicroUsd` | one character synthesised    |
 * | `videoSeconds`  | `videoPerUnitMicroUsd`    | one SECOND of video produced |
 *
 * At reserve these are the EXPECTED units (the hold is sized on them); at
 * finalize they are the MEASURED units (what was actually produced). A
 * non-token surface must finalize on measured units, never on zero tokens —
 * that is how an OpenAI image used to settle at $0.
 */
export type PaygUnitCounts = {
  imageUnits?: number;
  audioSeconds?: number;
  ttsCharacters?: number;
  videoSeconds?: number;
};

/**
 * Why a PAYG request was refused. Carries the numbers the user needs to act —
 * never an internal cost ceiling, a margin, or a provider rate.
 */
export type PaygRejection = {
  reason:
    | 'PAYG_CREDIT_EXHAUSTED'
    | 'PAYG_CAP_TOO_LOW'
    | 'PAYG_PROMPT_TOO_EXPENSIVE'
    | 'PLAN_CALL_LIMIT_EXCEEDED'
    | 'PAYG_MODEL_UNPRICED'
    | 'PAYG_PRICING_UNAVAILABLE'
    | 'PAYG_FREE_ALLOWANCE_EXHAUSTED'
    | 'PAYG_MODEL_NOT_IN_FREE_ALLOWANCE';
  availableMicroUsd: number;
  requiredMicroUsd: number | null;
};

/**
 * Threshold crossings the wallet emits so the product can warn before the wall.
 *
 * Expressed as a fraction of the period grant AND as an absolute floor, because
 * a percentage alone is the wrong shape: on a small plan 95%-consumed can
 * already be less than one request's hold, so the warning would fire after the
 * user was blocked rather than before.
 */
export type PaygWarningThreshold = {
  percentConsumed: number;
  minRemainingMicroUsd: number;
};

export type CreditBucketDelta = {
  bucket: CreditBucket;
  amountMicroUsd: number;
};
