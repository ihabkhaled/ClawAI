import { Injectable } from '@nestjs/common';
import { CREDIT_INTERNAL_API_BASE, PAYG_EXEMPT_PROVIDERS } from '@claw/shared-constants';
import {
  BillingErrorCode,
  PaygBillingMode,
  type PaygFinalizeOutcome,
  type PaygUnitCounts,
} from '@claw/shared-types';

import { PaygCreditExhaustedError } from './payg-credit-exhausted.error';
import { PAYG_FINALIZE_REFUSED_STATUSES } from './payg-finalize-retry.constants';
import { PaygFinalizeRetryQueue } from './payg-finalize-retry';
import type {
  PaygFinalizeAttempt,
  PaygFinalizeRetryOptions,
  PaygPendingFinalize,
} from './payg-finalize-retry.types';
import { PaygMeterHttpError } from './payg-meter-http.error';
import { readMediaQuote } from './payg-media-quote';
import {
  type PaygAnswer,
  readMayStartAnswer,
  readPlatformCostAnswer,
  toolCostWire,
} from './payg-money-answers';
import { PAYG_TOOL_COST_MICRO_USD_MAX } from './payg-money.constants';
import { readThreadCallVerdict } from './payg-thread-call-verdict';
import {
  type PaygFinalizeCalls,
  type PaygFinalizeUsage,
  type PaygHold,
  type PaygMayStartInput,
  type PaygMayStartResult,
  type PaygMediaQuote,
  type PaygMediaQuoteItem,
  type PaygMeterOptions,
  type PaygPlatformCostInput,
  type PaygPlatformCostResult,
  type PaygReleaseReason,
  type PaygReserveInput,
  type PaygThreadCallVerdict,
} from './payg-meter.types';

// Response shapes as they arrive off the wire. Narrowed by the guards below
// rather than cast, because an `as` here would let a malformed reply become a
// zero-dollar hold and a free frontier request.
// `maxOutputTokens` is OPTIONAL on purpose — see isWireUnmetered. An unmetered
// answer that omits it is valid, not malformed.
type WireUnmetered = { metered: false; reason: string; maxOutputTokens?: number };
type WireMetered = {
  metered: true;
  reservationId: string;
  maxOutputTokens: number;
  clamped: boolean;
  heldMicroUsd: number;
  availableAfterMicroUsd: number;
  freeAllowance?: boolean;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isWireMetered(value: unknown): value is WireMetered {
  return (
    isRecord(value) &&
    value['metered'] === true &&
    typeof value['reservationId'] === 'string' &&
    typeof value['maxOutputTokens'] === 'number' &&
    typeof value['heldMicroUsd'] === 'number'
  );
}

/**
 * An unmetered answer, WITHOUT requiring `maxOutputTokens`.
 *
 * That field used to be mandatory here, and it is the whole reason turning the
 * feature OFF blocked the entire product: auth answers a non-metered request
 * with `{ metered: false, reason }` and nothing else, the guard rejected it, the
 * reply fell through to "unparseable", and the meter failed CLOSED. With the
 * kill switch off every request is unmetered, so every paid model was refused
 * with "credit checks are temporarily unavailable" while nothing was being
 * charged at all.
 *
 * `metered: false` means no money is at stake. Failing closed on it is never
 * right, so the only thing this needs to establish is that the server said so.
 */
function isWireUnmetered(value: unknown): value is WireUnmetered {
  return isRecord(value) && value['metered'] === false;
}

function readErrorCode(payload: unknown): BillingErrorCode {
  return isRecord(payload) && typeof payload['errorCode'] === 'string'
    ? (payload['errorCode'] as BillingErrorCode)
    : BillingErrorCode.PAYG_CREDIT_EXHAUSTED;
}

/**
 * Reads auth-service's finalize reply, failing CLOSED on the one field that
 * discloses money (F108, ADR-078 addendum).
 *
 * The cost survives only when the server named the user `PAYG` AND sent a
 * non-negative safe integer. A missing, mistyped or unrecognised billing mode
 * becomes `UNKNOWN` and drops the cost - a client talking to a newer or older
 * auth-service must never turn "I do not understand this" into a disclosure.
 * Anything that is not an object (an old auth-service answers 204 with no body)
 * yields `undefined`, which every caller reads as "no cost to show".
 */
function readFinalizeOutcome(payload: unknown): PaygFinalizeOutcome | undefined {
  if (!isRecord(payload)) {
    return undefined;
  }
  const billingMode =
    payload['billingMode'] === PaygBillingMode.PAYG ||
    payload['billingMode'] === PaygBillingMode.SUBSCRIPTION
      ? payload['billingMode']
      : PaygBillingMode.UNKNOWN;
  const cost = payload['settledCostMicroUsd'];
  const disclosable =
    billingMode === PaygBillingMode.PAYG &&
    typeof cost === 'number' &&
    Number.isSafeInteger(cost) &&
    cost >= 0;
  return {
    settled: payload['settled'] === true,
    billingMode,
    ...(disclosable ? { settledCostMicroUsd: cost } : {}),
  };
}

function readNumber(payload: unknown, key: string): number {
  const value: unknown = isRecord(payload) ? Reflect.get(payload, key) : undefined;
  return typeof value === 'number' ? value : 0;
}

/**
 * The single client every service uses to meter a paid provider call.
 *
 * DELIBERATELY THIN. It calls auth-service and returns the answer. It contains
 * no PAYG classification, no pricing, no thresholds and no wallet arithmetic —
 * all of that lives in auth-service, because a policy compiled into this package
 * ships as six copies inside six `node_modules` directories and can then only be
 * changed by rebuilding six containers (ADR-082). The admin toggle on a
 * connector has to take effect without a deploy, so the decision cannot live
 * here.
 *
 * Usage, at every one of the surfaces that spends money:
 *
 * ```ts
 * const hold = await payg.reserve({ ... });
 * try {
 *   const out = await callProvider({ ...args, maxTokens: hold.maxOutputTokens });
 *   await payg.finalize(hold, usage, { toolCalls });
 * } catch (error) {
 *   await payg.release(hold, 'PROVIDER_ERROR');
 *   throw error;
 * }
 * ```
 */
@Injectable()
export class PaygMeter {
  private readonly authServiceUrl: string;
  private readonly interServiceToken: string;
  private readonly timeoutMs: number;
  private readonly exemptProviders: readonly string[];
  private readonly finalizeRetries: PaygFinalizeRetryQueue;

  constructor(options: PaygMeterOptions & PaygFinalizeRetryOptions) {
    // Linear reverse walk instead of /\/+$/ — that pattern is polynomial-ReDoS
    // on uncontrolled input and CodeQL flags it. Same fix as EntitlementsAdapter.
    let end = options.authServiceUrl.length;
    while (end > 0 && options.authServiceUrl[end - 1] === '/') {
      end -= 1;
    }
    this.authServiceUrl = options.authServiceUrl.slice(0, end);
    this.interServiceToken = options.interServiceToken;
    this.timeoutMs = options.timeoutMs ?? 5000;
    // `OLLAMA` is the hosted connector here (local runtimes are named `LOCAL` or `LLAMACPP`), so auth decides it.
    this.exemptProviders =
      options.exemptProviders ?? PAYG_EXEMPT_PROVIDERS.filter((provider) => provider !== 'OLLAMA');
    this.finalizeRetries = new PaygFinalizeRetryQueue(
      (entry) => this.sendPendingFinalize(entry),
      options,
    );
  }

  // Nest calls these on a provider instance, so every service that provides a PaygMeter starts the retry of what
  // an earlier run left in its store, and stops the timers on shutdown, with no wiring of its own.
  onApplicationBootstrap(): void {
    void this.resumePendingFinalizes().catch(() => undefined);
    this.finalizeRetries.startReplay();
  }

  onModuleDestroy(): void {
    this.stopFinalizeRetries();
  }

  /** Settles an earlier run left in the store; call once when the service starts. */
  resumePendingFinalizes(): Promise<number> {
    return this.finalizeRetries.resume();
  }

  /** One sweep of the store for settles no process is retrying; returns how many it sent. */
  sweepFinalizeStore(): Promise<number> {
    return this.finalizeRetries.replayOnce();
  }

  /** How many settles auth-service has not booked yet. */
  pendingFinalizeCount(): number {
    return this.finalizeRetries.size();
  }

  stopFinalizeRetries(): void {
    this.finalizeRetries.stop();
  }

  /**
   * Places a hold before the provider call and returns the ceiling to send.
   *
   * FAILS CLOSED for a metered provider, OPEN for an exempt one. If auth-service
   * is unreachable, a request to OpenAI is refused — waving it through would
   * hand out unbounded provider spend during exactly the outage where nobody is
   * watching — while a request to local Ollama proceeds, so an auth blip does
   * not take the whole product down. That asymmetry is decision D4, not an
   * oversight.
   *
   * @throws PaygCreditExhaustedError on a 402, or on an unreachable meter for a
   * metered provider.
   */
  async reserve(input: PaygReserveInput): Promise<PaygHold> {
    if (this.isExempt(input.provider)) {
      return PaygMeter.unmeteredHold(input.requestedMaxOutputTokens, 'NOT_PAYG');
    }

    let payload: unknown;
    try {
      payload = await this.request(`${CREDIT_INTERNAL_API_BASE}/reserve`, {
        userId: input.userId,
        requestId: input.requestId,
        provider: input.provider,
        model: input.model,
        surface: input.surface,
        workflow: input.workflow ?? null,
        promptTokens: Math.max(0, Math.floor(input.promptTokens)),
        cachedPromptTokens: Math.max(0, Math.floor(input.cachedPromptTokens ?? 0)),
        // Present only when positive, so a call that does not ask for caching
        // sends byte-for-byte the body it sent before F093.
        ...PaygMeter.positiveField(
          'cacheWritePromptTokens',
          Math.floor(input.cacheWritePromptTokens ?? 0),
        ),
        ...PaygMeter.positiveField('audioPromptTokens', Math.floor(input.audioPromptTokens ?? 0)),
        requestedMaxOutputTokens: Math.max(1, Math.floor(input.requestedMaxOutputTokens)),
        // A Threads call names its job budget so auth sizes the hold to what is left of the cap.
        ...(input.threadJobBudgetId ? { threadJobBudgetId: input.threadJobBudgetId } : {}),
        ...(input.clientKind === undefined ? {} : { clientKind: input.clientKind }),
        ...PaygMeter.unitWire(input),
        ...PaygMeter.fixedCostWire(input.fixedCostMicroUsd),
        ...toolCostWire(input.toolCostMicroUsd, input.fixedCostMicroUsd),
      });
    } catch (error) {
      if (error instanceof PaygCreditExhaustedError) {
        throw error;
      }
      // Unreachable meter on a provider we could not prove is free. The safe
      // direction is refusal: an unmetered frontier call is unbounded liability,
      // and the copy for PAYG_PRICING_UNAVAILABLE says "temporarily
      // unavailable" rather than blaming the user's balance.
      throw new PaygCreditExhaustedError(BillingErrorCode.PAYG_PRICING_UNAVAILABLE, 0, null);
    }

    if (isWireMetered(payload)) {
      if (input.threadJobBudgetId) {
        await this.admitThreadCall(input.threadJobBudgetId, input.requestId, payload);
      }
      return {
        metered: true,
        maxOutputTokens: payload.maxOutputTokens,
        clamped: payload.clamped === true,
        reservationId: payload.reservationId,
        heldMicroUsd: payload.heldMicroUsd,
        availableAfterMicroUsd: payload.availableAfterMicroUsd,
        reason: null,
        // Present only when true, so every existing hold keeps its exact shape.
        ...(payload.freeAllowance === true ? { freeAllowance: true } : {}),
        ...(input.threadJobBudgetId
          ? { threadJobBudgetId: input.threadJobBudgetId, threadJobRequestId: input.requestId }
          : {}),
      };
    }
    if (isWireUnmetered(payload)) {
      // Fall back to what the caller asked for when the server did not echo a
      // ceiling: an unmetered request has no balance to clamp against, so the
      // requested maximum IS the correct answer.
      const ceiling =
        typeof payload.maxOutputTokens === 'number'
          ? payload.maxOutputTokens
          : input.requestedMaxOutputTokens;
      const hold = PaygMeter.unmeteredHold(ceiling, 'NOT_PAYG');
      return { ...hold, reason: PaygMeter.narrowReason(payload.reason) };
    }
    // A reply we cannot parse is a reply we cannot trust with money.
    throw new PaygCreditExhaustedError(BillingErrorCode.PAYG_PRICING_UNAVAILABLE, 0, null);
  }

  /**
   * Settles a hold against what the call actually used.
   *
   * Never throws. By the time this runs the user already has their answer, and
   * turning a bookkeeping failure into a failed request would be a strictly
   * worse outcome.
   *
   * A settle that does not reach auth-service is kept and sent again with a growing
   * wait until auth-service books it, once: auth-service books a hold one time however
   * often it is told, and books a settle that arrives after the sweeper gave the hold
   * back. It is never dropped silently, so the output is never free.
   *
   * Returns what auth-service reported about the settlement, or `undefined`
   * when there is nothing to report: an unmetered hold, a failed request, or an
   * auth-service that predates the reply body. The cost inside it is present
   * only for a PAYG user (see `readFinalizeOutcome`); callers that ignore the
   * return value keep working exactly as before.
   */
  async finalize(
    hold: PaygHold,
    usage: PaygFinalizeUsage,
    calls: PaygFinalizeCalls = {},
  ): Promise<PaygFinalizeOutcome | undefined> {
    if (!hold.metered || hold.reservationId === null) {
      return undefined;
    }
    const body = {
      reservationId: hold.reservationId,
      usage: {
        promptTokens: Math.max(0, Math.floor(usage.promptTokens)),
        completionTokens: Math.max(0, Math.floor(usage.completionTokens)),
        cachedPromptTokens: Math.max(0, Math.floor(usage.cachedPromptTokens)),
        ...PaygMeter.positiveField(
          'cacheCreationPromptTokens',
          Math.floor(usage.cacheCreationPromptTokens ?? 0),
        ),
        ...PaygMeter.positiveField('audioPromptTokens', Math.floor(usage.audioPromptTokens ?? 0)),
        ...PaygMeter.positiveField(
          'cachedAudioPromptTokens',
          Math.floor(usage.cachedAudioPromptTokens ?? 0),
        ),
        reasoningTokens: Math.max(0, Math.floor(usage.reasoningTokens)),
      },
      toolCalls: Math.max(0, Math.floor(calls.toolCalls ?? 0)),
      searchCalls: Math.max(0, Math.floor(calls.searchCalls ?? 0)),
      ...PaygMeter.positiveField('codeRuns', Math.floor(calls.codeRuns ?? 0)),
      ...PaygMeter.unitWire(calls),
      ...PaygMeter.fixedCostWire(calls.fixedCostMicroUsd),
      // Clamped here only: a 400 on finalize loses the settlement, while on reserve it rightly refuses the call.
      ...toolCostWire(
        Math.min(calls.toolCostMicroUsd ?? 0, PAYG_TOOL_COST_MICRO_USD_MAX),
        calls.fixedCostMicroUsd,
      ),
    };
    let outcome: PaygFinalizeOutcome | undefined;
    try {
      outcome = readFinalizeOutcome(
        await this.request(`${CREDIT_INTERNAL_API_BASE}/finalize`, body),
      );
    } catch (error) {
      if (!PaygMeter.isRefused(error)) {
        await this.finalizeRetries.enqueue({
          reservationId: hold.reservationId,
          body,
          hold,
          attempts: 0,
          firstFailedAt: new Date().toISOString(),
        });
      }
    }
    await this.settleThreadCall(hold, outcome);
    return outcome;
  }

  /**
   * What counted pictures, songs and seconds of video would charge, margin included, before anything is
   * held. The ONLY way a service learns a media price: the margin is added by auth-service in one place, so
   * no caller multiplies a rate. Throws when auth-service cannot answer or answers an unexpected shape:
   * a caller that cannot price a job must refuse it, never start it unpriced.
   */
  async quoteMedia(items: readonly PaygMediaQuoteItem[]): Promise<PaygMediaQuote> {
    const raw = await this.request(`${CREDIT_INTERNAL_API_BASE}/media-quote`, { items });
    const quote = readMediaQuote(raw, items.length);
    if (quote === null) {
      throw new Error('PAYG meter: media-quote answered an unexpected shape');
    }
    return quote;
  }

  /**
   * Records what the platform paid for a call that took NO hold, so it counts toward the plan's money limit.
   * Never for a reserved call: it would count twice. Never throws and never retries: on `KEEP` the caller
   * stores the input and sends the same one again.
   */
  async recordPlatformCost(input: PaygPlatformCostInput): Promise<PaygPlatformCostResult> {
    if (Number.isNaN(input.occurredAt.getTime())) {
      return { status: 'REFUSED', code: 'VALIDATION_FAILED' };
    }
    const answer = await this.ask(`${CREDIT_INTERNAL_API_BASE}/platform-cost`, {
      userId: input.userId,
      requestId: input.requestId,
      provider: input.provider,
      model: input.model,
      surface: input.surface,
      costMicroUsd: Math.ceil(input.costMicroUsd),
      occurredAt: input.occurredAt.toISOString(),
    });
    return readPlatformCostAnswer(answer, input.occurredAt);
  }

  /**
   * "May this user start this job?" for work that takes no hold. Asked once, before the job; reserves nothing.
   * FAILS CLOSED when auth-service is away or older than the route (deploy auth first). A runtime on our own
   * hardware costs nothing and passes without asking. Never throws.
   */
  async mayStart(input: PaygMayStartInput): Promise<PaygMayStartResult> {
    if (input.provider !== undefined && this.isExempt(input.provider)) {
      return { allowed: true };
    }
    const expected = Math.ceil(input.expectedCostMicroUsd ?? 0);
    return readMayStartAnswer(
      await this.ask(`${CREDIT_INTERNAL_API_BASE}/may-start`, {
        userId: input.userId,
        ...(input.provider ? { provider: input.provider } : {}),
        ...(input.surface === undefined ? {} : { surface: input.surface }),
        ...PaygMeter.positiveField('expectedCostMicroUsd', expected),
      }),
    );
  }

  private async sendPendingFinalize(entry: PaygPendingFinalize): Promise<PaygFinalizeAttempt> {
    try {
      const outcome = readFinalizeOutcome(
        await this.request(`${CREDIT_INTERNAL_API_BASE}/finalize`, entry.body),
      );
      await this.settleThreadCall(entry.hold, outcome);
      return 'BOOKED';
    } catch (error) {
      return PaygMeter.isRefused(error) ? 'REFUSED' : 'RETRY';
    }
  }

  private static isRefused(error: unknown): boolean {
    return error instanceof PaygMeterHttpError && PAYG_FINALIZE_REFUSED_STATUSES.has(error.status);
  }

  /**
   * Settles a Threads call against its job budget. Never throws.
   *
   * auth-service settles the call itself at what the user was CHARGED when the
   * credit hold settles, so this request normally finds it done and changes
   * nothing. It is the fallback for a finalize that did not complete: then the
   * call is counted at the disclosed cost when there is one, and otherwise at
   * the hold (the conservative figure, never an under-count). It runs even when
   * the credit finalize itself failed, so a failed bookkeeping call cannot leave
   * a call RESERVED against the cap.
   */
  private async settleThreadCall(
    hold: PaygHold,
    outcome: PaygFinalizeOutcome | undefined,
  ): Promise<void> {
    if (!hold.threadJobBudgetId || !hold.threadJobRequestId) {
      return;
    }
    const settled =
      outcome?.billingMode === PaygBillingMode.SUBSCRIPTION
        ? 0
        : (outcome?.settledCostMicroUsd ?? hold.heldMicroUsd);
    try {
      await this.request('/internal/threads/budgets/calls/finalize', {
        budgetId: hold.threadJobBudgetId,
        requestId: hold.threadJobRequestId,
        settledMicroUsd: settled,
      });
    } catch {
      // The budget close releases anything still in flight.
    }
  }

  /**
   * Gives a hold back when the request never reached the user.
   *
   * Never throws, for the same reason as finalize, and idempotent on the
   * auth side — a double release is a no-op, not a double refund.
   */
  async release(hold: PaygHold, reason: PaygReleaseReason): Promise<void> {
    if (!hold.metered || hold.reservationId === null) {
      return;
    }
    try {
      await this.request(`${CREDIT_INTERNAL_API_BASE}/release`, {
        reservationId: hold.reservationId,
        reason,
      });
    } catch {
      // The credit sweeper reclaims the hold after PAYG_RESERVATION_TTL_MS.
      void reason;
    }
    // Independent of the credit release: a credit hiccup must not leave the call RESERVED
    // against the job's cap (the budget close would only release it at the end of the job).
    await this.releaseThreadCall(hold);
  }

  private async releaseThreadCall(hold: PaygHold): Promise<void> {
    if (!hold.threadJobBudgetId || !hold.threadJobRequestId) {
      return;
    }
    try {
      await this.request('/internal/threads/budgets/calls/release', {
        budgetId: hold.threadJobBudgetId,
        requestId: hold.threadJobRequestId,
      });
    } catch {
      // The budget close releases anything still in flight.
    }
  }

  private isExempt(provider: string): boolean {
    const normalized = provider.toUpperCase();
    return this.exemptProviders.some((exempt) => exempt.toUpperCase() === normalized);
  }

  /**
   * Books a metered Threads call against its job budget, or gives the credit
   * hold back and throws. The two ways it can fail are told apart on purpose:
   * a spend cap that is genuinely used up is `PAYG_CREDIT_EXHAUSTED` (with what
   * is left of the cap), while a budget that could not be consulted is
   * `PAYG_PRICING_UNAVAILABLE`, a temporary failure that a retry can clear.
   */
  private async admitThreadCall(
    budgetId: string,
    requestId: string,
    payload: WireMetered,
  ): Promise<void> {
    let verdict: PaygThreadCallVerdict;
    try {
      verdict = readThreadCallVerdict(
        await this.request('/internal/threads/budgets/calls/reserve', {
          budgetId,
          requestId,
          creditReservationId: payload.reservationId,
          amountMicroUsd: payload.heldMicroUsd,
          detailed: true,
        }),
      );
    } catch {
      await this.releaseWireHold(payload);
      throw new PaygCreditExhaustedError(BillingErrorCode.PAYG_PRICING_UNAVAILABLE, 0, null);
    }
    if (verdict.reserved) {
      return;
    }
    await this.releaseWireHold(payload);
    throw new PaygCreditExhaustedError(
      verdict.errorCode,
      verdict.remainingMicroUsd,
      payload.heldMicroUsd,
    );
  }

  private releaseWireHold(payload: WireMetered): Promise<void> {
    return this.release(
      {
        metered: true,
        reservationId: payload.reservationId,
        maxOutputTokens: payload.maxOutputTokens,
        clamped: payload.clamped,
        heldMicroUsd: payload.heldMicroUsd,
        availableAfterMicroUsd: payload.availableAfterMicroUsd,
        reason: null,
      },
      'CANCELLED',
    );
  }

  /** `{ [name]: value }` when `value` is a positive integer, else `{}`. */
  private static positiveField(name: string, value: number): Record<string, number> {
    return Number.isSafeInteger(value) && value > 0 ? { [name]: value } : {};
  }

  /**
   * The unit counts as they go on the wire: floored, and PRESENT ONLY WHEN
   * POSITIVE. A token-only call therefore sends byte-for-byte the body it sent
   * before unit metering existed, so an auth-service that predates these fields
   * sees nothing new, and one that knows them reads an absent field as zero.
   */
  private static unitWire(units: PaygUnitCounts): PaygUnitCounts {
    // Spelled out per field rather than looped over a key list: reserve and
    // finalize both go through here, so a unit cannot be forwarded on one and
    // dropped on the other — which would hold the right money and settle $0.
    const imageUnits = Math.floor(units.imageUnits ?? 0);
    const audioSeconds = Math.floor(units.audioSeconds ?? 0);
    const ttsCharacters = Math.floor(units.ttsCharacters ?? 0);
    const videoSeconds = Math.floor(units.videoSeconds ?? 0);
    return {
      ...(imageUnits > 0 ? { imageUnits } : {}),
      ...(audioSeconds > 0 ? { audioSeconds } : {}),
      ...(ttsCharacters > 0 ? { ttsCharacters } : {}),
      ...(videoSeconds > 0 ? { videoSeconds } : {}),
    };
  }

  /**
   * A fixed price on the wire. Present whenever the caller set one, ZERO
   * INCLUDED (a free minute is still a stated price, and auth requires the
   * field on a fixed-price surface); rounded UP so a fraction is never
   * under-charged. Absent otherwise, so every other call's body is unchanged.
   */
  private static fixedCostWire(fixedCostMicroUsd: number | undefined): Record<string, number> {
    return fixedCostMicroUsd === undefined
      ? {}
      : { fixedCostMicroUsd: Math.max(0, Math.ceil(fixedCostMicroUsd)) };
  }

  private static narrowReason(reason: string): PaygHold['reason'] {
    return reason === 'NOT_PAYG' ||
      reason === 'METERING_DISABLED' ||
      reason === 'ADMIN_BYPASS' ||
      reason === 'METER_UNAVAILABLE_EXEMPT'
      ? reason
      : 'NOT_PAYG';
  }

  private static unmeteredHold(maxOutputTokens: number, reason: PaygHold['reason']): PaygHold {
    return {
      metered: false,
      maxOutputTokens,
      clamped: false,
      reservationId: null,
      heldMicroUsd: 0,
      availableAfterMicroUsd: 0,
      reason,
    };
  }

  /** The status and body of one call, or `null` when nothing answered. */
  private async ask(path: string, body: unknown): Promise<PaygAnswer | null> {
    try {
      return await this.post(path, body, async (response) => ({
        status: response.status,
        payload:
          response.status === 204 ? null : ((await response.json().catch(() => null)) as unknown),
      }));
    } catch {
      return null;
    }
  }

  private async post<T>(
    path: string,
    body: unknown,
    read: (response: Response) => Promise<T>,
  ): Promise<T> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const response = await fetch(`${this.authServiceUrl}/api/v1${path}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          // The credit routes are guarded, unlike internal/quota. Without this
          // every call is a 401 the meter reads as an outage.
          Authorization: `Service ${this.interServiceToken}`,
        },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
      return await read(response);
    } finally {
      clearTimeout(timer);
    }
  }

  private request(path: string, body: unknown): Promise<unknown> {
    return this.post(path, body, async (response) => {
      if (response.status === 402) {
        const payload: unknown = await response.json().catch(() => null);
        throw new PaygCreditExhaustedError(
          readErrorCode(payload),
          readNumber(payload, 'availableMicroUsd'),
          isRecord(payload) && typeof payload['requiredMicroUsd'] === 'number'
            ? payload['requiredMicroUsd']
            : null,
        );
      }
      if (response.status === 401 || response.status === 403) {
        // A misconfiguration, not an outage, and the two need different fixes.
        // Failing closed is still right — but the operator must be able to tell
        // "our token is wrong" from "auth is down" without reading a diff.
        throw new PaygMeterHttpError(
          `PAYG meter rejected: ${path} → ${String(response.status)}. ` +
            'INTER_SERVICE_AUTH_TOKEN is missing or does not match auth-service. ' +
            'Every paid model stays blocked until this is fixed.',
          response.status,
        );
      }
      if (!response.ok) {
        throw new PaygMeterHttpError(
          `PAYG meter request failed: ${path} → ${String(response.status)}`,
          response.status,
        );
      }
      return response.status === 204 ? undefined : ((await response.json()) as unknown);
    });
  }
}
