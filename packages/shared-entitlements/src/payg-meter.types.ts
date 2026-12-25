import type {
  BillingErrorCode,
  ClientSurface,
  PaygSurface,
  PaygUnitCounts,
} from '@claw/shared-types';

/**
 * Everything the auth-service needs to price and gate one provider call.
 *
 * `requestId` is the idempotency key for the hold: a retried request reuses its
 * reservation instead of taking a second one. It must be stable across retries
 * of the SAME logical call and distinct between different calls — a compare run
 * fanning out to five lanes needs five ids, and a tool loop needs one per turn,
 * or N paid turns get billed as one.
 *
 * The optional unit counts (`imageUnits`, `audioSeconds`, `ttsCharacters`, `videoSeconds`) are
 * the EXPECTED quantities of a non-token call — one per requested image, the
 * clip length of a transcription, the text length of a speech request. auth
 * sizes the hold on them, so a surface priced per unit reserves real money
 * instead of $0. Omit them for an ordinary token call.
 */
export type PaygReserveInput = {
  userId: string;
  requestId: string;
  /**
   * The id names one piece of stored work (a file's transcript): once it has been charged, a redo takes no
   * hold. Never set for a call a user can ask for again.
   */
  oncePerRequestId?: boolean;
  /** Present only for a Threads generation call with an active aggregate cap. */
  threadJobBudgetId?: string;
  provider: string;
  model: string;
  surface: PaygSurface;
  workflow?: string;
  promptTokens: number;
  cachedPromptTokens?: number;
  /**
   * The most of the prompt that could be billed as a prompt-cache WRITE (F093).
   * Set ONLY when the request actually asks the provider to cache — auth holds
   * those tokens at the write rate, because settlement is capped at the hold and
   * an under-sized hold silently absorbs the write premium. Omit otherwise.
   */
  cacheWritePromptTokens?: number;
  /** Prompt tokens expected to be audio; held at the model's audio rate when it has one. */
  audioPromptTokens?: number;
  requestedMaxOutputTokens: number;
  /**
   * The caller's stated price in integer micro-USD, ONLY for a fixed-price
   * surface (Live Intelligence, priced by live-service's versioned policy).
   * auth holds exactly this, with no rate lookup, and requires every token and
   * unit count to be 0; any other surface answers 400. Omit otherwise.
   */
  fixedCostMicroUsd?: number;
  /**
   * Vendor tool fees expected beside the tokens, in micro-USD: ALL of them, searches and code runs included.
   * Money, never tokens. Rounded up, sent only when positive, never together with a fixed price.
   */
  toolCostMicroUsd?: number;
  /**
   * Which app asked (analytics only; auth stores it on the usage row and never
   * prices on it). Sent only when known, so an older auth-service sees nothing new.
   */
  clientKind?: ClientSurface;
} & PaygUnitCounts;

/**
 * The hold, as every call site sees it.
 *
 * `maxOutputTokens` is present on BOTH branches deliberately. An unmetered call
 * still gets back the ceiling it should use, so a caller never has to ask "was
 * this metered?" before deciding what to send the provider — it always sends
 * `hold.maxOutputTokens`. Making the field conditional is what would let a
 * clamped ceiling be silently ignored on the branch that matters.
 */
export type PaygHold = {
  metered: boolean;
  /** ALWAYS send this to the provider. Never the value you asked for. */
  maxOutputTokens: number;
  /** True when the ceiling was reduced to fit the balance. The user must be told. */
  clamped: boolean;
  reservationId: string | null;
  heldMicroUsd: number;
  availableAfterMicroUsd: number;
  reason: PaygUnmeteredReason | null;
  /**
   * True when auth-service admitted the call on the plan's free allowance
   * (ADR-142). The hold is `metered` with a `reservationId` so finalize and
   * release still reach auth, but `heldMicroUsd` is 0: finalize moves no money and
   * a release gives the allowance count back. Call sites need not branch on it.
   */
  freeAllowance?: boolean;
  threadJobBudgetId?: string;
  threadJobRequestId?: string;
};

export type PaygUnmeteredReason =
  | 'NOT_PAYG'
  | 'METERING_DISABLED'
  | 'ADMIN_BYPASS'
  | 'ALREADY_CHARGED'
  /** auth-service was unreachable AND the provider is PAYG-exempt, so the call proceeds unmetered. */
  | 'METER_UNAVAILABLE_EXEMPT';

/** Measured usage handed back after the provider answered. */
export type PaygFinalizeUsage = {
  promptTokens: number;
  completionTokens: number;
  cachedPromptTokens: number;
  /**
   * Subset of `promptTokens` the provider WROTE into its prompt cache (F093).
   * Disjoint from `cachedPromptTokens`. Optional: absent means zero, and it is
   * sent on the wire only when positive.
   */
  cacheCreationPromptTokens?: number;
  /** Subset of `promptTokens` that was audio input. Sent only when positive. */
  audioPromptTokens?: number;
  /**
   * Audio served from the prompt cache: part of both `cachedPromptTokens` and
   * `audioPromptTokens`. Sent only when positive.
   */
  cachedAudioPromptTokens?: number;
  reasoningTokens: number;
};

/**
 * Everything the orchestrator counted rather than the provider reported.
 *
 * The unit counts here are MEASURED: images actually returned, seconds actually
 * transcribed, characters actually synthesised. A non-token surface finalizes on
 * these, never on zero tokens — an image API reports no usage, so settling on
 * tokens alone prices every generation at $0.
 */
export type PaygFinalizeCalls = PaygUnitCounts & {
  toolCalls?: number;
  searchCalls?: number;
  /** Vendor code runs the call made. Sent only when positive; auth prices them at the model's code-run rate. */
  codeRuns?: number;
  /** The settled price for a fixed-price hold; auth charges min(this, held). See PaygReserveInput. */
  fixedCostMicroUsd?: number;
  /**
   * Only vendor fees that `searchCalls` and `codeRuns` do NOT price: one fee sent both ways is charged twice.
   * Rounded up and clamped to 0..100,000,000 (a refused settle would be lost), sent only when positive,
   * never together with a fixed price.
   */
  toolCostMicroUsd?: number;
};

export type PaygReleaseReason = 'PROVIDER_ERROR' | 'CANCELLED' | 'TIMEOUT';

/**
 * auth-service's verdict on one Threads model call against its job budget.
 *
 * `errorCode` is the honest reason a refused call is refused: the job's spend cap
 * (`PAYG_CREDIT_EXHAUSTED`, with what is left of it) is a different thing from a
 * budget that could not be consulted (`PAYG_PRICING_UNAVAILABLE`, temporary).
 */
export type PaygThreadCallVerdict =
  { reserved: true } | { reserved: false; errorCode: BillingErrorCode; remainingMicroUsd: number };

export type PaygMeterOptions = {
  /** Base URL of auth-service, e.g. https://auth-service:4001 */
  authServiceUrl: string;
  /**
   * `INTER_SERVICE_AUTH_TOKEN`. REQUIRED — the credit routes move money and are
   * guarded by `ServiceTokenGuard`, unlike the older `@Public()` `internal/quota`
   * endpoints this package also talks to.
   *
   * Omitting it does NOT degrade gracefully: every reserve comes back 401, the
   * meter cannot tell that from an outage, and it fails closed — so every paid
   * model in the product is refused with "credit checks are temporarily
   * unavailable" while the wallet sits full. That was a live incident, which is
   * why this is not optional.
   */
  interServiceToken: string;
  timeoutMs?: number;
  /**
   * Providers that never cost money, so a meter outage must not block them.
   * Defaults to `PAYG_EXEMPT_PROVIDERS`. The metered set is NOT configured here
   * on purpose — that decision is the auth-service's alone (ADR-082).
   */
  exemptProviders?: readonly string[];
};

/** One counted piece of a media job to price: a price key (with its size) and the units it uses. */
export type PaygMediaQuoteItem = {
  provider: string;
  /** The price key, with its size where the model is priced by size (`videoPriceKey(model, height)`). */
  model: string;
  imageUnits?: number;
  videoSeconds?: number;
  ttsCharacters?: number;
};

/**
 * What auth-service would charge for the items, margin included. Only the charge: never a vendor price and
 * never the margin. An item with no usable price is UNPRICED and the caller must refuse, never treat it as free.
 */
export type PaygMediaQuote = {
  items: ({ status: 'PRICED'; chargeMicroUsd: number } | { status: 'UNPRICED' })[];
  totalMicroUsd: number;
  allPriced: boolean;
};

/** A vendor cost that took no hold. Send final costs only, once per paid call; never for a reserved call. */
export type PaygPlatformCostInput = {
  userId: string;
  /** Unique across all services and users, forever: build it from service, job id and step. At most 128. */
  requestId: string;
  provider: string;
  model: string;
  surface: PaygSurface;
  costMicroUsd: number;
  /** When the money was spent; auth takes this UTC month or the previous one. */
  occurredAt: Date;
};

export type PaygPlatformCostRefusal =
  | 'PLATFORM_COST_CONFLICT'
  | 'PLATFORM_COST_OUT_OF_PERIOD'
  | 'VALIDATION_FAILED'
  | 'ENTITY_NOT_FOUND';

/**
 * What the caller does with its stored cost: `RECORDED` / `ALREADY_RECORDED` done; `REFUSED` never send again
 * (log or alert); `KEEP` send the SAME input again later. `httpStatus` is null when nothing answered.
 */
export type PaygPlatformCostResult =
  | { status: 'RECORDED' }
  | { status: 'ALREADY_RECORDED' }
  | { status: 'REFUSED'; code: PaygPlatformCostRefusal }
  | { status: 'KEEP'; httpStatus: number | null };

export type PaygMayStartInput = {
  userId: string;
  provider?: string;
  surface?: PaygSurface;
  /** Past the plan limit, bought credit must cover this. */
  expectedCostMicroUsd?: number;
};

/**
 * `LIMIT_REACHED` show the plan limit text (or the text of `code`), with no figure. `TRY_AGAIN` auth is away:
 * say "try again", never "limit reached". `INVALID_REQUEST` a caller fault: alert. `UNKNOWN_USER` do not start.
 */
export type PaygMayStartRefusal =
  'LIMIT_REACHED' | 'TRY_AGAIN' | 'INVALID_REQUEST' | 'UNKNOWN_USER';

export type PaygMayStartResult =
  { allowed: true } | { allowed: false; reason: PaygMayStartRefusal; code: BillingErrorCode };
