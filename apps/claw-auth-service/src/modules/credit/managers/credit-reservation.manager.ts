import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { CachedSettingsReader } from '@claw/shared-settings';
import { PAYG_MIN_VIABLE_OUTPUT_TOKENS, RESEARCH_UNPRICED_MODEL } from '@claw/shared-constants';
import {
  BillingErrorCode,
  type ModelCostRates,
  PaygBillingMode,
  type PaygFinalizeOutcome,
  type PaygReservationOutcome,
  PaygSurface,
  type RawTokenBreakdown,
  TokenUsageSource,
  UserRole,
} from '@claw/shared-types';
import {
  calculateCostMicroUsd,
  clampOutputTokensToBalance,
  toRawTokenBreakdown,
} from '@claw/shared-utilities';

import { QuotaRejectionWindow } from '../../../common/enums/quota-rejection-window.enum';
import { BusinessException, PaygRejectionException } from '../../../common/errors';
import { RedisService } from '../../../infrastructure/redis/redis.service';
import {
  CreditLedgerKind,
  type UserCreditWallet,
  type WeightedUsageRecord,
  WeightedUsageState,
} from '../../../generated/prisma';
import { secondsUntilEndOfUtcMonth } from '../../../common/utilities/period-key.utility';
import { AuthRepository } from '../../auth/repositories/auth.repository';
import { ADJUST_QUOTA_LUA, RESERVE_QUOTA_LUA } from '../../quota/constants/quota-redis.constants';
import { WeightedUsageRepository } from '../../quota/repositories/weighted-usage.repository';
import {
  type QuotaCounterTtls,
  type QuotaPeriodKeys,
  type WeightedFinalizeInput,
  type WeightedReserveResult,
} from '../../quota/types/quota.types';
import {
  buildAdjustArgv,
  buildPeriodKeys,
  buildQuotaKeys,
  buildReserveArgv,
  parseReserveOutcome,
  readQuotaCounterTtls,
} from '../../quota/utilities/quota-reservation.utility';
import { SystemSettingService } from '../../system-settings/services/system-setting.service';
import { authSettingsRegistry } from '../../tunable-settings/settings/auth.settings';
import { ConnectorPolicyClient } from '../clients/connector-policy.client';
import { ModelRateClient } from '../clients/model-rate.client';
import { CreditLedgerRepository } from '../repositories/credit-ledger.repository';
import { CreditBillingModeService } from '../services/credit-billing-mode.service';
import { CreditEventService } from '../services/credit-event.service';
import { CreditFreeAllowanceService } from '../services/credit-free-allowance.service';
import { CreditGrantService } from '../services/credit-grant.service';
import { CreditLateSettleService } from '../services/credit-late-settle.service';
import { ThreadJobBudgetCreditLinkService } from '../services/thread-job-budget-credit-link.service';
import { PlanCallLimitService } from '../services/plan-call-limit.service';
import { CreditPlanCeilingService } from '../services/credit-plan-ceiling.service';
import { boughtCreditMicroUsd } from '../utilities/bought-credit.utility';
import { applyPlanCallLimits } from '../utilities/plan-call-limits.utility';
import { CreditWalletService } from '../services/credit-wallet.service';
import {
  FREE_ALLOWANCE_LEDGER_REASON_RETURNED,
  FREE_ALLOWANCE_LEDGER_REASON_USED,
  FREE_ALLOWANCE_LEDGER_REASON_USED_UNCOUNTED,
} from '../constants/credit-free-allowance.constants';
import {
  CREDIT_HOLD_OVERDRAWN_REASON,
  CREDIT_HOLD_SPLIT_TRIES,
  PLATFORM_COST_SURFACES,
} from '../constants/credit.constants';
import {
  type CreditBucketSplit,
  type CreditFinalizeInput,
  type CreditFixedPriceViolation,
  type CreditFreeAllowanceAdmission,
  type CreditFreeAllowancePolicy,
  type CreditReserveInput,
  type CreditSettlement,
  type CreditStateGate,
  type PaygClassification,
  type PaygRateSnapshot,
  type PricedUsage,
} from '../types/credit.types';
import { type MediaMarginCall } from '../types/credit-media-margin.types';
import { availableMicroUsd, toSafeBalanceNumber } from '../utilities/credit-bucket.utility';
import {
  buildCreditLimits,
  buildCreditReleaseDeltas,
  buildCreditReservationInput,
  creditHoldKeys,
  parseHoldCounter,
  splitHoldAcrossBuckets,
} from '../utilities/credit-reservation.utility';
import {
  isCappedAllowance,
  isFreeAllowanceEligible,
} from '../utilities/credit-free-allowance.utility';
import { isCreditChargingOn } from '../utilities/credit-metering.utility';
import {
  finalizeFixedPriceViolation,
  fixedSettlementMicroUsd,
  reserveFixedPriceViolation,
} from '../utilities/credit-fixed-price.utility';
import {
  chargeWithMediaMargin,
  isMediaMarginCall,
  ratesWithMediaMargin,
} from '../utilities/media-margin.utility';
import {
  codeRunsWithoutRate,
  usesTokensWithoutTokenPrice,
} from '../utilities/token-call-price.utility';
import {
  hasPublishedPriceList,
  isCostFreeProvider,
  isExemptProvider,
  isMeteredProvider,
  isUsablePaygRate,
} from '../utilities/payg-classification.utility';

/**
 * The chokepoint. Every dollar this platform spends on a metered provider
 * passes through `reserve` first.
 *
 * The ORDER of the checks is the design:
 *   1. kill switch — read ONCE, here, not at eleven call sites
 *   2. provider exemption — local compute costs nothing marginal
 *   3. administrator — bypasses metering entirely
 *   4. connector policy — the admin toggle, at provider grain
 *   5. price — an unpriced metered model is BLOCKED, never free
 *   6. idempotency — a retried request reuses its hold
 *   7. affordability clamp — the answer is shortened to fit the balance
 *   8. atomic Lua — the only place two concurrent requests are ordered
 *   9. durable write — Redis has already moved, so a failure gives it back
 *  10. free allowance (ADR-142, updated 2026-10-02):
 *      - a CAPPED plan (Free: N requests per credit connector per month) with no
 *        purchased credit is COUNTED FIRST, before the wallet: request N+1 is
 *        refused with PAYG_FREE_ALLOWANCE_EXHAUSTED whatever the grant holds;
 *      - with purchased credit, or an unlimited allowance, credit is spent first
 *        and the allowance is the fallback when 7/8 refused;
 *      - with the kill switch OFF the cap is still enforced (count only), because
 *        it is the plan's promise, not wallet metering.
 *
 * PAST THE PLAN'S MONTHLY MONEY LIMIT (REQ-QUOTA-001) every call is taken from the user's BOUGHT credit only
 * (never the plan's grant), whether or not its connector is billed in credit, with the same atomic hold and
 * settlement, and no free request is admitted any more. It is refused with `PROVIDER_COST_BUDGET_EXCEEDED` once the bought credit is
 * used up too. With the kill switch off nothing can be charged, so the limit simply refuses.
 *
 * A picture, clip, voice, transcription or router call the PLATFORM pays (kill switch off, or a connector not
 * billed in credit) takes a hold of zero money whose row carries the expected cost: it counts toward the monthly
 * limit at once, and settling it replaces the expected cost by the real one. Nothing moves in the wallet.
 * A call that is never settled keeps the expected cost: a lost settlement is not a free call.
 *
 * Steps 1–4 short-circuit before the wallet is read: a local chat must not pay
 * for a Postgres round trip it does not need.
 *
 * A FIXED-PRICE surface (Live Intelligence, `FIXED_PRICE_SURFACES`) takes a
 * shorter road: kill switch, administrator, idempotency, then a hold of exactly
 * the caller's `fixedCostMicroUsd` through the same atomic Lua and durable
 * write. No rate, no connector policy, no free allowance (see credit.constants).
 */
@Injectable()
export class CreditReservationManager {
  private readonly logger = new Logger(CreditReservationManager.name);

  constructor(
    private readonly redis: RedisService,
    private readonly wallets: CreditWalletService,
    private readonly grants: CreditGrantService,
    private readonly rates: ModelRateClient,
    private readonly policy: ConnectorPolicyClient,
    private readonly settings: SystemSettingService,
    private readonly usage: WeightedUsageRepository,
    private readonly users: AuthRepository,
    private readonly events: CreditEventService,
    private readonly ledger: CreditLedgerRepository,
    private readonly freeAllowance: CreditFreeAllowanceService,
    private readonly billingModes: CreditBillingModeService,
    private readonly threadBudgets: ThreadJobBudgetCreditLinkService,
    private readonly planLimits: PlanCallLimitService,
    private readonly tunables: CachedSettingsReader,
    private readonly lateSettles: CreditLateSettleService,
    private readonly planCeiling: CreditPlanCeilingService,
  ) {}

  async reserve(input: CreditReserveInput): Promise<PaygReservationOutcome> {
    this.logger.debug(
      `reserve: user=${input.userId} provider=${input.provider} model=${input.model}`,
    );
    CreditReservationManager.assertFixedPriceContract(reserveFixedPriceViolation(input));
    if (await this.isAlreadyCharged(input)) {
      return {
        metered: false,
        reason: 'ALREADY_CHARGED',
        maxOutputTokens: input.requestedMaxOutputTokens,
      };
    }
    if (input.fixedCostMicroUsd !== undefined) {
      return this.reserveFixedPrice(input, input.fixedCostMicroUsd);
    }
    const classification = await this.classify(input.userId, input.provider, input.model);
    if (!classification.isPayg) {
      return this.reserveUnmetered(input, classification.reason);
    }
    this.assertTokenPrice(input, classification.rate);
    const existing = await this.usage.findOpenPaygReservation(input.userId, input.requestId);
    if (existing !== null) {
      this.logger.warn(`reserve: reusing hold for repeated request=${input.requestId}`);
      return this.reuseHold(existing, input.requestedMaxOutputTokens);
    }
    // A Threads job makes dozens of calls against one cap. Held at the provider's dearest rate
    // (routing's stand-in for a model nobody priced) a single call swallows nearly the whole cap and
    // the job is then billed at a price that is not the model's. Refuse it up front, before any hold,
    // with the code that tells the owner to pick another model (D06-b).
    if (input.threadJobBudgetId !== undefined && classification.rate.isFallbackRate) {
      this.logger.warn(
        `reserve: ${input.provider}/${input.model} has no published price - refused for a Threads job`,
      );
      throw new PaygRejectionException(BillingErrorCode.PAYG_MODEL_UNPRICED, 0, null);
    }
    return this.takeHold(
      input,
      classification.rate,
      await this.threadBudgets.spendCeilingMicroUsd(input.threadJobBudgetId),
    );
  }

  /**
   * Stored work redone under its old id because the result was lost after the charge (a crash between settle
   * and save). Only a caller whose id names ONE piece of stored work asks for this.
   */
  private async isAlreadyCharged(input: CreditReserveInput): Promise<boolean> {
    if (
      input.oncePerRequestId !== true ||
      !(await this.usage.hasChargedPaygRequest(input.userId, input.requestId))
    ) {
      return false;
    }
    this.logger.warn(`reserve: already charged, not charging again request=${input.requestId}`);
    return true;
  }

  // ── calls that take no credit ─────────────────────────────────────────────

  /**
   * The plan's limits on a call that moves no credit, and the cost record of a platform-paid one. Echoes the
   * ceiling asked for: every reply carries `maxOutputTokens`, or PaygMeter reads it as malformed and refuses.
   */
  private async reserveUnmetered(
    input: CreditReserveInput,
    reason: Extract<PaygReservationOutcome, { metered: false }>['reason'],
  ): Promise<PaygReservationOutcome> {
    if (reason === 'METERING_DISABLED') {
      // The kill switch is read before the role, so an administrator must be exempted here too:
      // with the switch off (production's default) an admin on no plan fell back to the Free
      // plan's per-call limits and every large Highlight Studio step was refused as "needs credit".
      const isAdmin = await this.isAdministrator(input.userId);
      const limited = isAdmin ? input : await this.withinPlan(input);
      const outcome = await this.enforceCapWhileUnmetered(limited);
      return outcome.metered || isAdmin ? outcome : this.recordPlatformCall(limited, outcome);
    }
    if (reason === 'ADMIN_BYPASS') {
      return { metered: false, reason, maxOutputTokens: input.requestedMaxOutputTokens };
    }
    const isExemptAdmin =
      isExemptProvider(input.provider) && (await this.isAdministrator(input.userId));
    if (!isExemptAdmin && (await this.paysFromBoughtCreditOnly(input))) {
      return this.continueOnBoughtCredit(input);
    }
    const limited = await this.withPlanCallLimits(input);
    return this.recordPlatformCall(limited, {
      metered: false,
      reason,
      maxOutputTokens: limited.requestedMaxOutputTokens,
    });
  }

  /**
   * The cost record of a call the platform pays. A model with no usable price stays unrecorded and allowed:
   * unknown is never refused and never given a made-up figure.
   */
  private async recordPlatformCall(
    input: CreditReserveInput,
    unmetered: PaygReservationOutcome,
  ): Promise<PaygReservationOutcome> {
    if (!PLATFORM_COST_SURFACES.has(input.surface) || isCostFreeProvider(input.provider)) {
      return unmetered;
    }
    const rate = await this.rates.findRate(input.provider, input.model);
    if (rate === null || !isUsablePaygRate(rate)) {
      this.logger.warn(
        `reserve: ${input.provider}/${input.model} has no usable price - platform cost unknown`,
      );
      return unmetered;
    }
    const existing = await this.usage.findOpenPlatformReservation(input.userId, input.requestId);
    const reservationId = existing?.reservationId ?? randomUUID();
    if (existing === null) {
      await this.usage.createReservation({
        reservationId,
        input: {
          ...buildCreditReservationInput(input, { grantMicroUsd: 0n, purchasedMicroUsd: 0n }),
          estimatedCostMicroUsd: CreditReservationManager.expectedCostMicroUsd(input, rate),
          isPayg: false,
        },
        ...buildPeriodKeys(new Date()),
      });
    }
    return {
      metered: true,
      reservationId,
      maxOutputTokens: input.requestedMaxOutputTokens,
      clamped: false,
      heldMicroUsd: 0,
      availableAfterMicroUsd: 0,
    };
  }

  /** A row priced only per picture, second or character cannot price a call that uses tokens: refused, never 0. */
  private assertTokenPrice(input: CreditReserveInput, rate: PaygRateSnapshot): void {
    const tokens =
      input.promptTokens + input.requestedMaxOutputTokens + (input.audioPromptTokens ?? 0);
    if (usesTokensWithoutTokenPrice({ ...input, tokens }, rate.rates)) {
      this.logger.error(
        `reserve: ${input.provider}/${input.model} has no token price and the call uses tokens - refused`,
      );
      throw new PaygRejectionException(BillingErrorCode.PAYG_MODEL_UNPRICED, 0, null);
    }
  }

  // ── past the plan's monthly money limit (REQ-QUOTA-001) ───────────────────

  /**
   * Past the money limit every call; a call a token window has no room for only when the user has bought credit,
   * so everyone else is billed exactly as before. The wallet is read only when a window is short.
   */
  private async paysFromBoughtCreditOnly(
    input: CreditReserveInput,
    wallet?: UserCreditWallet,
  ): Promise<boolean> {
    const { userId, provider, surface } = input;
    if (await this.planCeiling.isReached(userId, provider, surface)) {
      return true;
    }
    if (!(await this.planCeiling.isTokenWindowShort(input))) {
      return false;
    }
    const held = wallet ?? (await this.grants.ensureCurrentPeriod(userId)).wallet;
    return boughtCreditMicroUsd(held) > 0n;
  }

  /**
   * A call the platform would have paid, made past the plan's monthly money limit: held on BOUGHT credit only,
   * settled and released like any other hold. The atomic Lua step orders concurrent calls, so together they can
   * never hold more than was bought. Ollama cloud without a published price is neither refused nor charged.
   */
  private async continueOnBoughtCredit(input: CreditReserveInput): Promise<PaygReservationOutcome> {
    const existing = await this.usage.findOpenPaygReservation(input.userId, input.requestId);
    if (existing !== null) {
      this.logger.warn(`reserve: reusing hold for repeated request=${input.requestId}`);
      return this.reuseHold(existing, input.requestedMaxOutputTokens);
    }
    const balances = await this.grants.ensureCurrentPeriod(input.userId);
    if (boughtCreditMicroUsd(balances.wallet) <= 0n) {
      throw this.planCeiling.refusal(input.userId);
    }
    const rate = await this.boughtCreditRate(input);
    if (
      rate === null &&
      ((await this.planCeiling.hasEndedTrial(input.userId)) ||
        (await this.planCeiling.isTokenWindowShort(input)))
    ) {
      throw new PaygRejectionException(BillingErrorCode.PAYG_MODEL_UNPRICED, 0, null);
    }
    if (rate === null) {
      this.logger.warn(
        `reserve: ${input.provider}/${input.model} has no published price - cost unknown, not charged`,
      );
      return {
        metered: false,
        reason: 'NOT_PAYG',
        maxOutputTokens: input.requestedMaxOutputTokens,
      };
    }
    this.assertTokenPrice(input, rate);
    return this.holdBoughtCredit(input, balances.wallet, rate);
  }

  /** The hold of every call past the money limit: the BOUGHT bucket pays, the plan's grant is never touched. */
  private async holdBoughtCredit(
    input: CreditReserveInput,
    wallet: UserCreditWallet,
    rate: PaygRateSnapshot,
    spendCeilingMicroUsd?: number,
  ): Promise<PaygReservationOutcome> {
    const bought = toSafeBalanceNumber(boughtCreditMicroUsd(wallet));
    if (bought <= 0) {
      throw this.planCeiling.refusal(input.userId);
    }
    const { spendable, capIsBinding } = CreditReservationManager.spendableWithin(
      bought,
      spendCeilingMicroUsd,
    );
    const clamp = this.clampToBalance(input, rate, spendable);
    if (clamp.status !== 'AFFORDABLE') {
      throw CreditReservationManager.refusalFor(clamp, spendable, capIsBinding);
    }
    try {
      return await this.commitHold(input, wallet, BigInt(clamp.worstCaseCostMicroUsd), clamp, true);
    } catch (error) {
      // A concurrent call took the last of the bought credit: both are used up.
      throw error instanceof PaygRejectionException
        ? this.planCeiling.refusal(input.userId)
        : error;
    }
  }

  /** `null` only for a published price list that does not name the model; every other gap refuses as usual. */
  private async boughtCreditRate(input: CreditReserveInput): Promise<PaygRateSnapshot | null> {
    if (!hasPublishedPriceList(input.provider)) {
      return this.requireRate(input.provider, input.model);
    }
    const rate = await this.rates.findRate(input.provider, input.model);
    if (rate === null) {
      throw new PaygRejectionException(BillingErrorCode.PAYG_PRICING_UNAVAILABLE, 0, null);
    }
    return isUsablePaygRate(rate) ? rate : null;
  }

  /** A Threads call is also bounded by what is left of its job's cap, so its hold is sized to FIT the cap. */
  private static spendableWithin(
    available: number,
    spendCeilingMicroUsd: number | undefined,
  ): { spendable: number; capIsBinding: boolean } {
    return {
      spendable:
        spendCeilingMicroUsd === undefined ? available : Math.min(available, spendCeilingMicroUsd),
      // True when the job's cap, not the wallet, is what stops this call (D-L2-06).
      capIsBinding:
        spendCeilingMicroUsd !== undefined &&
        spendCeilingMicroUsd > 0 &&
        spendCeilingMicroUsd < available,
    };
  }

  /** What a platform-paid call is expected to cost the platform at most: list price, no media margin. */
  private static expectedCostMicroUsd(input: CreditReserveInput, rate: PaygRateSnapshot): bigint {
    const clamp = CreditReservationManager.clampAtRates(input, rate.rates, Number.MAX_SAFE_INTEGER);
    const model = clamp.status === 'AFFORDABLE' ? BigInt(clamp.worstCaseCostMicroUsd) : 0n;
    return model + BigInt(input.toolCostMicroUsd ?? 0);
  }

  private clampToBalance(
    input: CreditReserveInput,
    rate: PaygRateSnapshot,
    balanceMicroUsd: number,
  ): ReturnType<typeof clampOutputTokensToBalance> {
    // Vendor tool fees are money beside the tokens: held in full, and never counted as tokens.
    const toolCost = input.toolCostMicroUsd ?? 0;
    if (toolCost > 0 && toolCost > balanceMicroUsd) {
      return { status: 'PROMPT_UNAFFORDABLE', promptCostMicroUsd: toolCost };
    }
    // A media call is held at the vendor price plus the margin, rounded up, so the settlement
    // (`priceUsage`, same utility) can never exceed the hold.
    const rates = isMediaMarginCall(input)
      ? ratesWithMediaMargin(rate.rates, this.mediaMarginBps())
      : rate.rates;
    const clamp = CreditReservationManager.clampAtRates(input, rates, balanceMicroUsd - toolCost);
    return clamp.status === 'AFFORDABLE'
      ? { ...clamp, worstCaseCostMicroUsd: clamp.worstCaseCostMicroUsd + toolCost }
      : clamp;
  }

  private static clampAtRates(
    input: CreditReserveInput,
    rates: ModelCostRates,
    balanceMicroUsd: number,
  ): ReturnType<typeof clampOutputTokensToBalance> {
    return clampOutputTokensToBalance({
      rates,
      balanceMicroUsd,
      promptTokens: input.promptTokens,
      cachedPromptTokens: input.cachedPromptTokens,
      // F093: held at the write rate, because settlement is capped at the hold.
      cacheWritePromptTokens: input.cacheWritePromptTokens,
      audioPromptTokens: input.audioPromptTokens,
      requestedMaxOutputTokens: input.requestedMaxOutputTokens,
      minViableOutputTokens: PAYG_MIN_VIABLE_OUTPUT_TOKENS,
      // EXPECTED units, fixed before the call: held up front like the prompt,
      // so a per-image generation reserves its real price instead of $0.
      imageUnits: input.imageUnits,
      audioSeconds: input.audioSeconds,
      ttsCharacters: input.ttsCharacters,
      videoSeconds: input.videoSeconds,
    });
  }

  /**
   * Reconciles a hold against what the provider actually used.
   *
   * Never throws for an unknown or already-settled reservation. The user has
   * their answer by this point, and turning a bookkeeping miss into a request
   * failure would show an error for a message that succeeded.
   *
   * Reports what happened (F108). The settled cost rides back ONLY for a user
   * billed per use - see `outcomeFor`. An unknown or already-settled
   * reservation answers `settled: false` with no cost, so a replay can never
   * re-disclose a figure.
   */
  async finalize(input: CreditFinalizeInput): Promise<PaygFinalizeOutcome> {
    const record = await this.claimRecord(input.reservationId, 'finalize');
    if (record === null) {
      return CreditReservationManager.notSettled();
    }
    // Read before anything moves: a fixed-price reservation is known by the
    // surface on its RESERVATION row, and a finalize that breaks the contract
    // is refused while the hold is still intact. A free-allowance call has no
    // such row and is never fixed-price.
    const attribution = record.isFreeAllowance
      ? null
      : await this.ledger.findReservationAttribution(record.reservationId);
    CreditReservationManager.assertFixedPriceContract(
      finalizeFixedPriceViolation(input, attribution?.surface ?? null),
    );
    const breakdown = CreditReservationManager.breakdownOf(input);
    // actualMicroUsd (priced.vendorMicroUsd) is the VENDOR cost and stays on the usage row as such. What the
    // user pays is priced.chargedMicroUsd: the same figure on every call but a media call, which adds the margin.
    const priced = await this.pricedFor(record, input, breakdown, attribution?.surface ?? null);
    const row = CreditReservationManager.finalizedRow(
      input.reservationId,
      breakdown,
      priced,
      !record.isPayg,
    );
    if (!record.isPayg) {
      // A platform-paid call: only its cost is written. No wallet, no ledger, nothing disclosed to the user.
      const moved = await this.usage.markFinalized(row);
      return { settled: moved > 0, billingMode: PaygBillingMode.UNKNOWN };
    }
    if (record.isFreeAllowance) {
      return (await this.usage.markFinalized(row)) === 0
        ? this.lateOrNotSettled(record, priced, attribution)
        : this.settleFreeAllowance(record, priced.vendorMicroUsd);
    }
    // The state change RESERVED -> FINALIZED and the wallet movement are ONE database transaction: a crash can
    // neither leave a hold marked settled with its money still held, nor move the money twice.
    const settlement = await this.settle(record, priced.chargedMicroUsd, attribution, (tx) =>
      this.usage.markFinalized(row, tx),
    );
    if (settlement === null) {
      return this.lateOrNotSettled(record, priced, attribution);
    }
    // The job budget counts what the user was CHARGED, not what was held.
    await this.threadBudgets.settleForReservation(input.reservationId, settlement.chargedMicroUsd);
    return this.outcomeFor(record.userId, settlement);
  }

  /** What the provider reported, as the priced token breakdown (and the measured non-token units). */
  private static breakdownOf(input: CreditFinalizeInput): ReturnType<typeof toRawTokenBreakdown> {
    return toRawTokenBreakdown(
      {
        promptTokens: input.promptTokens,
        completionTokens: input.completionTokens,
        totalTokens: input.promptTokens + input.completionTokens,
        cachedPromptTokens: input.cachedPromptTokens,
        // Priced at the write rate only when the rate row publishes one
        // (`calculateCostMicroUsd`); otherwise it stays ordinary input.
        ...(input.cacheCreationPromptTokens === undefined
          ? {}
          : { cacheCreationPromptTokens: input.cacheCreationPromptTokens }),
        ...(input.audioPromptTokens === undefined
          ? {}
          : { audioPromptTokens: input.audioPromptTokens }),
        ...(input.cachedAudioPromptTokens === undefined
          ? {}
          : { cachedAudioPromptTokens: input.cachedAudioPromptTokens }),
        reasoningTokens: input.reasoningTokens,
        estimated: false,
        // Settlement prices what the provider actually reported, so the counts
        // are measured rather than inferred from text.
        source: TokenUsageSource.NATIVE,
      },
      {
        toolCalls: input.toolCalls,
        searchCalls: input.searchCalls,
        codeRuns: input.codeRuns,
        // MEASURED units. A non-token surface (an OpenAI image reports no usage
        // at all) is priced by these, never by its zero tokens.
        imageUnits: input.imageUnits,
        audioSeconds: input.audioSeconds,
        ttsCharacters: input.ttsCharacters,
        videoSeconds: input.videoSeconds,
      },
    );
  }

  /**
   * Adds the vendor's tool fee to the cost and the charge (no margin), never above what was held. A price that
   * stands in for an unknown one is the whole hold (or expected cost), and the fee is already inside it. Only a
   * free request's expected cost leaves the fee out.
   */
  private static withToolCost(
    priced: PricedUsage,
    record: WeightedUsageRecord,
    toolCostMicroUsd: bigint,
  ): PricedUsage {
    if (toolCostMicroUsd <= 0n) {
      return priced;
    }
    if (priced.isStandIn === true && !record.isFreeAllowance) {
      return priced;
    }
    const vendorMicroUsd = priced.vendorMicroUsd + toolCostMicroUsd;
    const wanted = priced.chargedMicroUsd + toolCostMicroUsd;
    const held = record.creditGrantMicroUsd + record.creditPurchasedMicroUsd;
    const capped = wanted < held ? wanted : held;
    // A call that held no money is not charged: its row carries the cost only.
    const chargedMicroUsd = record.isFreeAllowance || !record.isPayg ? vendorMicroUsd : capped;
    return { ...priced, vendorMicroUsd, chargedMicroUsd };
  }

  /**
   * A fixed price is the caller's versioned policy, not a rate: no lookup, and never more than the hold. The
   * breakdown is all zeros (the contract above). Every other call is priced from the rate card.
   */
  private async pricedFor(
    record: WeightedUsageRecord,
    input: CreditFinalizeInput,
    breakdown: ReturnType<typeof toRawTokenBreakdown>,
    surface: string | null,
  ): Promise<PricedUsage> {
    return input.fixedCostMicroUsd === undefined
      ? CreditReservationManager.withToolCost(
          await this.priceUsage(record, breakdown, {
            surface,
            imageUnits: input.imageUnits,
            videoSeconds: input.videoSeconds,
            audioSeconds: input.audioSeconds,
            ttsCharacters: input.ttsCharacters,
          }),
          record,
          BigInt(input.toolCostMicroUsd ?? 0),
        )
      : CreditReservationManager.pricedAtCost(
          fixedSettlementMicroUsd(
            input.fixedCostMicroUsd,
            record.creditGrantMicroUsd + record.creditPurchasedMicroUsd,
          ),
        );
  }

  /**
   * The usage row's settled figures: vendor cost always, margin and charge only for a media call. The user's own
   * usage breakdown shows the weighted column, so a platform-paid call puts its tokens there, never its cost.
   */
  private static finalizedRow(
    reservationId: string,
    breakdown: ReturnType<typeof toRawTokenBreakdown>,
    priced: PricedUsage,
    isPlatformPaid: boolean,
  ): WeightedFinalizeInput {
    return {
      reservationId,
      // Reports count every fresh and cached prompt token; audio is only priced apart.
      rawInputTokens: breakdown.inputTokens + (breakdown.audioInputTokens ?? 0),
      rawCachedTokens: breakdown.cachedInputTokens + (breakdown.cachedAudioInputTokens ?? 0),
      rawCacheWriteTokens: breakdown.cacheWriteInputTokens ?? 0,
      rawReasoningTokens: breakdown.reasoningTokens,
      rawOutputTokens: breakdown.outputTokens,
      toolCallCount: breakdown.toolCalls,
      actualWeightedTokens: isPlatformPaid
        ? CreditReservationManager.tokensOf(breakdown)
        : toSafeBalanceNumber(priced.vendorMicroUsd),
      actualCostMicroUsd: priced.vendorMicroUsd,
      ...(priced.isMediaCall
        ? { mediaMarginBps: priced.marginBps, chargedMicroUsd: priced.chargedMicroUsd }
        : {}),
    };
  }

  private static tokensOf(breakdown: ReturnType<typeof toRawTokenBreakdown>): number {
    return (
      breakdown.inputTokens +
      (breakdown.audioInputTokens ?? 0) +
      breakdown.cachedInputTokens +
      (breakdown.cachedAudioInputTokens ?? 0) +
      (breakdown.cacheWriteInputTokens ?? 0) +
      breakdown.outputTokens +
      breakdown.reasoningTokens
    );
  }

  /**
   * The hold was not RESERVED any more. A hold the sweeper gave back is still charged, once (REVIEW item 3);
   * a hold already settled, or released for another reason, answers "not settled" as before.
   */
  private async lateOrNotSettled(
    record: WeightedUsageRecord,
    priced: PricedUsage,
    attribution: { surface: string | null; workflow: string | null } | null,
  ): Promise<PaygFinalizeOutcome> {
    const late = await this.lateSettles.book({
      record,
      actualMicroUsd: priced.chargedMicroUsd,
      vendorMicroUsd: priced.vendorMicroUsd,
      marginBps: priced.isMediaCall ? priced.marginBps : null,
      surface: attribution?.surface ?? null,
      workflow: attribution?.workflow ?? record.workflow,
    });
    if (late !== null) {
      await this.threadBudgets.settleForReservation(record.reservationId, late.chargedMicroUsd);
      return this.outcomeFor(record.userId, late);
    }
    this.logger.warn(`finalize: reservation ${record.reservationId} was already settled`);
    return CreditReservationManager.notSettled();
  }

  /**
   * The platform absorbed this call: nothing was held, so nothing moves. The slot stays used (it was a real
   * provider call) and `actualCostMicroUsd` on the row records what the platform paid.
   */
  private async settleFreeAllowance(
    record: WeightedUsageRecord,
    vendorMicroUsd: bigint,
  ): Promise<PaygFinalizeOutcome> {
    this.logger.log(`finalize: reservation=${record.reservationId} settled on the free allowance`);
    // The meter held the worst case at admission; it now carries what the call really cost.
    await this.freeAllowance.settleSpend(
      { userId: record.userId, provider: record.provider, periodKey: record.monthKey },
      record.estimatedCostMicroUsd,
      vendorMicroUsd,
    );
    // F108: the user was charged nothing and the figure is what the PLATFORM
    // paid, so no cost is disclosed. UNKNOWN is the fail-closed answer.
    // The user paid nothing, so a Threads job's budget counts nothing either.
    await this.threadBudgets.settleForReservation(record.reservationId, 0n);
    return { settled: true, billingMode: PaygBillingMode.UNKNOWN };
  }

  /**
   * The finalize reply for a settlement that just moved money.
   *
   * The disclosed amount is what was CHARGED, not the priced `actualMicroUsd`:
   * the two differ only when a provider overruns the clamped ceiling, where the
   * charge is capped at the hold. The user must never be shown more than they
   * paid, and a figure above the charge would leak provider cost.
   *
   * The cost is attached only on a positive PAYG answer, so SUBSCRIPTION and
   * UNKNOWN replies carry no cost field at all, and only when it is a safe
   * integer (an absurd amount is withheld rather than rounded). Zero is a real
   * cost and is kept.
   */
  private async outcomeFor(
    userId: string,
    settlement: CreditSettlement,
  ): Promise<PaygFinalizeOutcome> {
    const billingMode = await this.billingModes.resolve(userId);
    const charged = settlement.chargedMicroUsd;
    const disclosable =
      billingMode === PaygBillingMode.PAYG &&
      charged >= 0n &&
      charged <= BigInt(Number.MAX_SAFE_INTEGER);
    return {
      settled: true,
      billingMode,
      ...(disclosable ? { settledCostMicroUsd: Number(charged) } : {}),
    };
  }

  private static notSettled(): PaygFinalizeOutcome {
    return { settled: false, billingMode: PaygBillingMode.UNKNOWN };
  }

  // ── fixed-price surfaces (ADR-221) ────────────────────────────────────────

  /** A broken fixed-price contract is the caller's bug: a coded 400, nothing moves. */
  private static assertFixedPriceContract(violation: CreditFixedPriceViolation | null): void {
    if (violation !== null) {
      throw new BusinessException(
        'fixedCostMicroUsd is required for, and only for, a fixed-price surface, with every count 0',
        violation,
        HttpStatus.BAD_REQUEST,
      );
    }
  }

  /**
   * Reserves a caller-priced call: exactly `fixedCostMicroUsd`, or the ordinary
   * credit refusal. The kill switch and the administrator bypass apply as for
   * every surface. The exempt-provider and connector-policy checks do not: the
   * provider here is a ledger label (live-service sends `CLAW_LIVE`), not a
   * connector anybody can toggle, and reading it as "not PAYG" would make every
   * paid minute free. Never on the free allowance (rule 37 item 22).
   */
  private async reserveFixedPrice(
    input: CreditReserveInput,
    fixedCostMicroUsd: number,
  ): Promise<PaygReservationOutcome> {
    if (input.surface === PaygSurface.RESEARCH) {
      const unheld = await this.researchWithoutHold(input, fixedCostMicroUsd);
      if (unheld !== null) {
        return unheld;
      }
    }
    if (!(await isCreditChargingOn(this.settings, input.userId))) {
      // The money limit is not read here: the unit may belong to a running job, which must not be cut off for
      // money nobody is charged. A caller that wants the limit asks `may-start` before the job.
      return {
        metered: false,
        reason: 'METERING_DISABLED',
        maxOutputTokens: input.requestedMaxOutputTokens,
      };
    }
    const user = await this.users.findUserById(input.userId);
    if (user !== null && user.role === UserRole.ADMIN) {
      return {
        metered: false,
        reason: 'ADMIN_BYPASS',
        maxOutputTokens: input.requestedMaxOutputTokens,
      };
    }
    const existing = await this.usage.findOpenPaygReservation(input.userId, input.requestId);
    if (existing !== null) {
      this.logger.warn(`reserveFixedPrice: reusing hold for repeated request=${input.requestId}`);
      return this.reuseHold(existing, input.requestedMaxOutputTokens);
    }
    const balances = await this.grants.ensureCurrentPeriod(input.userId);
    const hold = BigInt(fixedCostMicroUsd);
    // Past the money limit only BOUGHT credit pays, here as on every other hold.
    const pastLimit = await this.planCeiling.isReached(input.userId, input.provider, input.surface);
    if (pastLimit && hold > boughtCreditMicroUsd(balances.wallet)) {
      throw this.planCeiling.refusal(input.userId);
    }
    if (hold > balances.availableMicroUsd) {
      // EXHAUSTED, not TOO_EXPENSIVE: there is no prompt to shorten, only credit to add.
      throw new PaygRejectionException(
        BillingErrorCode.PAYG_CREDIT_EXHAUSTED,
        toSafeBalanceNumber(balances.availableMicroUsd),
        fixedCostMicroUsd,
      );
    }
    // A concurrent request that takes the credit first makes the Lua refuse with
    // the same PAYG_CREDIT_EXHAUSTED; there is no allowance to fall back on.
    return this.commitHold(
      input,
      balances.wallet,
      hold,
      { maxOutputTokens: input.requestedMaxOutputTokens, clamped: false },
      pastLimit,
    );
  }

  /**
   * A search or page read is held only once the monthly money limit is reached: below it the plan covers
   * it. `null` means take the hold. A vendor priced 0 takes nothing; one with no stored price cannot be
   * paid from credit, so past the limit it is refused, as is any search while nobody is charged credit.
   */
  private async researchWithoutHold(
    input: CreditReserveInput,
    priceMicroUsd: number,
  ): Promise<PaygReservationOutcome | null> {
    const unpriced = input.model === RESEARCH_UNPRICED_MODEL;
    const unheld: PaygReservationOutcome = {
      metered: false,
      reason: 'NOT_PAYG',
      maxOutputTokens: input.requestedMaxOutputTokens,
    };
    if (priceMicroUsd === 0 && !unpriced) {
      return unheld;
    }
    const user = await this.users.findUserById(input.userId);
    if (user !== null && user.role === UserRole.ADMIN) {
      return { ...unheld, reason: 'ADMIN_BYPASS' };
    }
    if (!(await this.planCeiling.isReached(input.userId, input.provider, input.surface))) {
      return unheld;
    }
    if (unpriced || !(await isCreditChargingOn(this.settings, input.userId))) {
      this.logger.warn(`reserveFixedPrice: ${input.model} refused past the money limit`);
      throw this.planCeiling.refusal(input.userId);
    }
    return null;
  }

  /**
   * What the request actually cost, in integer micro-USD.
   *
   * The rate is normally still in the cache from the reserve a few seconds ago.
   * When it is NOT — a price lookup that fails between reserve and finalize —
   * the full hold is charged rather than nothing. The hold is the worst case
   * the user was already told about and can never exceed it, whereas charging
   * zero would make every pricing outage a window of free frontier inference.
   */
  private async priceUsage(
    record: WeightedUsageRecord,
    breakdown: RawTokenBreakdown,
    call: MediaMarginCall,
  ): Promise<PricedUsage> {
    const held = record.creditGrantMicroUsd + record.creditPurchasedMicroUsd;
    // A call that held no money has the cost expected at admission instead, so an outage cannot record it as free.
    const worstCase =
      record.isFreeAllowance || !record.isPayg ? record.estimatedCostMicroUsd : held;
    const rate = await this.rates.findRate(record.provider, record.model);
    if (rate === null || !isUsablePaygRate(rate)) {
      this.logger.error(
        `priceUsage: no price for ${record.provider}/${record.model} at finalize — charging the hold`,
      );
      // A media hold already carries the margin, and the vendor cost is unknown here, so no margin is
      // recorded for this row.
      return CreditReservationManager.standIn(worstCase);
    }
    if (
      usesTokensWithoutTokenPrice(
        { ...call, tokens: breakdown.inputTokens + breakdown.outputTokens },
        rate.rates,
      )
    ) {
      // A hold taken before this check existed, or a caller that reported tokens it did not reserve: the
      // tokens cannot be priced, so the hold is charged rather than the call recorded as free.
      this.logger.error(
        `priceUsage: ${record.provider}/${record.model} has no token price but the call used tokens — charging the hold`,
      );
      return CreditReservationManager.standIn(worstCase);
    }
    if (codeRunsWithoutRate(breakdown.codeRuns ?? 0, rate.rates)) {
      // The vendor ran code but the rate card publishes no code-run price: unknown is never free.
      this.logger.error(
        `priceUsage: ${record.provider}/${record.model} ran code but has no code-run rate — charging the hold`,
      );
      return CreditReservationManager.standIn(worstCase);
    }
    const vendorMicroUsd = BigInt(calculateCostMicroUsd(breakdown, rate.rates));
    if (!record.isPayg && vendorMicroUsd === 0n && worstCase > 0n) {
      this.logger.warn(
        `priceUsage: ${record.provider}/${record.model} was settled with no usage — recording the expected cost`,
      );
      return CreditReservationManager.standIn(worstCase);
    }
    if (record.isFreeAllowance || !record.isPayg || !isMediaMarginCall(call)) {
      return CreditReservationManager.pricedAtCost(vendorMicroUsd);
    }
    const marginBps = this.mediaMarginBps();
    const withMargin = chargeWithMediaMargin(vendorMicroUsd, marginBps);
    return {
      vendorMicroUsd,
      // Never above the hold: the hold was sized with the same margin, rounded up.
      chargedMicroUsd: withMargin < held ? withMargin : held,
      marginBps,
      isMediaCall: true,
    };
  }

  /** The margin in force, from the registry (default 20%). The single read of `auth.mediaMarginBps`. */
  private mediaMarginBps(): number {
    return this.tunables.get(authSettingsRegistry.settings.mediaMarginBps);
  }

  /** The hold, or the cost expected at admission, in place of a price that is not known. */
  private static standIn(microUsd: bigint): PricedUsage {
    return { ...CreditReservationManager.pricedAtCost(microUsd), isStandIn: true };
  }

  private static pricedAtCost(microUsd: bigint): PricedUsage {
    return {
      vendorMicroUsd: microUsd,
      chargedMicroUsd: microUsd,
      marginBps: null,
      isMediaCall: false,
    };
  }

  /**
   * Gives an unspent hold back.
   *
   * Idempotent BY THE DATABASE: the state transition is a conditional
   * `updateMany` and the money only moves when it reports one row. A double
   * release is a no-op, not a double refund — the difference between a retry
   * and free money.
   */
  async release(reservationId: string, reason: string): Promise<void> {
    const record = await this.claimRecord(reservationId, 'release');
    if (record === null) {
      return;
    }
    if (!record.isPayg) {
      await this.usage.markReleased(reservationId);
      return;
    }
    if (record.isFreeAllowance) {
      if ((await this.usage.markReleased(reservationId)) === 0) {
        this.logger.warn(`release: reservation ${reservationId} was already settled`);
        return;
      }
      await this.returnFreeAllowance(record, reason);
      return;
    }
    const wallet = await this.wallets.ensure(record.userId);
    // RELEASED and its RESERVATION_RELEASE ledger row are ONE transaction, so a settle that arrives right after
    // always finds the release it must book against (late settle), and a crash cannot leave one without the other.
    const released = await this.wallets.applyRelease({
      userId: record.userId,
      walletId: wallet.id,
      reservationId,
      held: CreditReservationManager.heldSplit(record),
      kind: CreditLedgerKind.RESERVATION_RELEASE,
      reason,
      gate: (tx) => this.usage.markReleased(reservationId, tx),
    });
    if (released === null) {
      this.logger.warn(`release: reservation ${reservationId} was already settled`);
      return;
    }
    await this.releaseCounters(record);
  }

  // ── classification ────────────────────────────────────────────────────────

  private async classify(
    userId: string,
    provider: string,
    model: string,
  ): Promise<PaygClassification> {
    if (!(await isCreditChargingOn(this.settings, userId))) {
      return { isPayg: false, reason: 'METERING_DISABLED' };
    }
    if (isExemptProvider(provider)) {
      return { isPayg: false, reason: 'NOT_PAYG' };
    }
    const user = await this.users.findUserById(userId);
    if (user !== null && user.role === UserRole.ADMIN) {
      return { isPayg: false, reason: 'ADMIN_BYPASS' };
    }
    const policy = await this.policy.getPolicy();
    return !isMeteredProvider(provider, policy, ConnectorPolicyClient.defaultForProvider(provider))
      ? { isPayg: false, reason: 'NOT_PAYG' }
      : { isPayg: true, rate: await this.requireRate(provider, model) };
  }

  /**
   * Resolves a usable price or refuses.
   *
   * The two failures are deliberately different codes. "We could not reach the
   * price registry" is OUR outage and must not be dressed up as the user's
   * empty wallet, or we sell a top-up that was never needed.
   */
  private async requireRate(provider: string, model: string): Promise<PaygRateSnapshot> {
    const rate = await this.rates.findRate(provider, model);
    if (rate === null) {
      this.logger.error(`requireRate: no price available for ${provider}/${model}`);
      throw new PaygRejectionException(BillingErrorCode.PAYG_PRICING_UNAVAILABLE, 0, null);
    }
    if (!isUsablePaygRate(rate)) {
      this.logger.error(`requireRate: ${provider}/${model} is unpriced or a local-compute answer`);
      throw new PaygRejectionException(BillingErrorCode.PAYG_MODEL_UNPRICED, 0, null);
    }
    return rate;
  }

  // ── holding ───────────────────────────────────────────────────────────────

  private async takeHold(
    input: CreditReserveInput,
    rate: PaygRateSnapshot,
    spendCeilingMicroUsd?: number,
  ): Promise<PaygReservationOutcome> {
    // Brings the period grant up to date FIRST. A user whose month rolled over
    // a minute ago must not be told they are out of credit because a background
    // job has not run yet.
    const balances = await this.grants.ensureCurrentPeriod(input.userId);
    // The plan's grant and its free requests are plan money: past the monthly limit only bought credit pays.
    // A call the token windows have no room for is held the same way, for a user who has bought credit.
    if (await this.paysFromBoughtCreditOnly(input, balances.wallet)) {
      return this.holdBoughtCredit(input, balances.wallet, rate, spendCeilingMicroUsd);
    }
    const available = toSafeBalanceNumber(balances.availableMicroUsd);
    const { spendable, capIsBinding } = CreditReservationManager.spendableWithin(
      available,
      spendCeilingMicroUsd,
    );
    const allowance = await this.freeAllowance.resolvePolicy(input.userId);
    if (
      allowance !== null &&
      isCappedAllowance(allowance) &&
      balances.wallet.purchasedMicroUsd <= 0n
    ) {
      const capped = await this.admitOnCappedAllowance(input, rate, allowance, available);
      if (capped !== null) {
        return capped;
      }
    }
    const clamp = this.clampToBalance(input, rate, spendable);
    if (clamp.status !== 'AFFORDABLE') {
      return this.admitOnFreeAllowanceOr(
        input,
        rate,
        allowance,
        CreditReservationManager.refusalFor(clamp, spendable, capIsBinding),
      );
    }
    try {
      return await this.commitHold(
        input,
        balances.wallet,
        BigInt(clamp.worstCaseCostMicroUsd),
        clamp,
      );
    } catch (error) {
      // The atomic check refused (a concurrent request took the credit). Same
      // fallback as an empty wallet; anything that is not a credit refusal is a
      // real failure and keeps propagating.
      if (error instanceof PaygRejectionException) {
        return this.admitOnFreeAllowanceOr(input, rate, allowance, error);
      }
      throw error;
    }
  }

  /**
   * The credit refusal a non-affordable clamp outcome maps to. An empty wallet is
   * EXHAUSTED, not "too expensive": both refuse, but they tell the user to do
   * different things ("shorten the conversation" cannot work at a balance of
   * zero, and a free-tier user hits it on their very first paid message). Only
   * report TOO_EXPENSIVE when there is real credit that this prompt outgrew.
   */
  private static refusalFor(
    clamp: Exclude<ReturnType<typeof clampOutputTokensToBalance>, { status: 'AFFORDABLE' }>,
    available: number,
    capIsBinding = false,
  ): PaygRejectionException {
    if (capIsBinding) {
      // The wallet could pay; the Thread's own spend cap is smaller than this call's hold. Telling
      // the owner their credit ran out sends them to buy credit the cap would still refuse.
      return new PaygRejectionException(
        BillingErrorCode.PAYG_CAP_TOO_LOW,
        available,
        clamp.status === 'PROMPT_UNAFFORDABLE' ? clamp.promptCostMicroUsd : null,
      );
    }
    if (clamp.status === 'PROMPT_UNAFFORDABLE') {
      return new PaygRejectionException(
        available > 0
          ? BillingErrorCode.PAYG_PROMPT_TOO_EXPENSIVE
          : BillingErrorCode.PAYG_CREDIT_EXHAUSTED,
        available,
        clamp.promptCostMicroUsd,
      );
    }
    return new PaygRejectionException(BillingErrorCode.PAYG_CREDIT_EXHAUSTED, available, null);
  }

  // ── free allowance (ADR-142) ──────────────────────────────────────────────

  /**
   * Cap-first admission for a plan that gives a finite number of free requests a
   * month and a user with no purchased credit. The count is the contract: request
   * N+1 on this connector is refused with `PAYG_FREE_ALLOWANCE_EXHAUSTED` even if
   * a grant could pay, so a Free account stops at exactly the plan's number.
   *
   * Returns `null` only for a per-unit surface (image, video, audio), which the
   * allowance never covers: the wallet decides those exactly as before (ADR-139).
   */
  private async admitOnCappedAllowance(
    input: CreditReserveInput,
    rate: PaygRateSnapshot,
    allowance: CreditFreeAllowancePolicy,
    available: number,
  ): Promise<PaygReservationOutcome | null> {
    const attempt = await this.freeAllowance.tryAdmit(input, rate, allowance, new Date());
    switch (attempt.status) {
      case 'ADMITTED':
        return this.persistFreeAllowance(input, attempt.admission);
      case 'SPENT':
        this.logger.log(
          `admitOnCappedAllowance: cap of ${String(attempt.limit)} spent provider=${input.provider}`,
        );
        throw CreditReservationManager.allowanceExhausted(available);
      case 'PROMPT_TOO_LARGE':
        throw new PaygRejectionException(
          BillingErrorCode.PAYG_PROMPT_TOO_EXPENSIVE,
          available,
          null,
        );
      case 'MODEL_NOT_COVERED':
        throw new PaygRejectionException(
          BillingErrorCode.PAYG_MODEL_NOT_IN_FREE_ALLOWANCE,
          available,
          null,
        );
      case 'INELIGIBLE':
        return null;
    }
  }

  /**
   * The cap with the metering kill switch OFF. Nothing is priced or held, but a
   * plan that promises "N free requests per credit connector" still stops at N:
   * on 2026-10-02 a Free account made unlimited Claude calls in production
   * because the switch row was missing. Only a capped plan, a metered (credit)
   * connector, a non-administrator and an eligible surface are counted;
   * everything else stays exactly as unmetered as before.
   */
  /**
   * Applies the plan's per-call limits to a request the platform pays for (ADR-197).
   *
   * Returns the request with its output ceiling clamped, or refuses it with
   * `PLAN_CALL_LIMIT_EXCEEDED` when no answer can fit. A local or exempt provider costs
   * nothing, so it is left alone. The refusal carries no figure: the plan's dollar cap is an
   * internal control and is never shown to a user.
   */
  private async withPlanCallLimits(input: CreditReserveInput): Promise<CreditReserveInput> {
    if (isExemptProvider(input.provider)) {
      return input;
    }
    const limits = await this.planLimits.resolve(input.userId);
    if (limits === null) {
      return input;
    }
    const rate = await this.rates.findRate(input.provider, input.model);
    const outcome = applyPlanCallLimits(
      limits,
      {
        promptTokens: input.promptTokens,
        cachedPromptTokens: input.cachedPromptTokens,
        cacheWritePromptTokens: input.cacheWritePromptTokens,
        audioPromptTokens: input.audioPromptTokens,
        requestedMaxOutputTokens: input.requestedMaxOutputTokens,
        imageUnits: input.imageUnits,
        audioSeconds: input.audioSeconds,
        ttsCharacters: input.ttsCharacters,
        videoSeconds: input.videoSeconds,
      },
      rate !== null && isUsablePaygRate(rate) ? rate.rates : null,
    );
    if (outcome.status === 'REFUSED') {
      this.logger.warn(
        `withPlanCallLimits: ${outcome.reason} user=${input.userId} ${input.provider}/${input.model} promptTokens=${String(input.promptTokens)}`,
      );
      throw new PaygRejectionException(BillingErrorCode.PLAN_CALL_LIMIT_EXCEEDED, 0, null);
    }
    return { ...input, requestedMaxOutputTokens: outcome.maxOutputTokens };
  }

  /**
   * A call the platform pays, by a user who is not an administrator: refused once the plan's monthly usage limit
   * is reached, otherwise held to the plan's per-call limits. A call billed in credit never comes here.
   */
  private async withinPlan(input: CreditReserveInput): Promise<CreditReserveInput> {
    await this.planCeiling.assertUnderCeiling(input.userId, input.provider, input.surface);
    return this.withPlanCallLimits(input);
  }

  private async enforceCapWhileUnmetered(
    input: CreditReserveInput,
  ): Promise<PaygReservationOutcome> {
    const unmetered: PaygReservationOutcome = {
      metered: false,
      reason: 'METERING_DISABLED',
      maxOutputTokens: input.requestedMaxOutputTokens,
    };
    if (isExemptProvider(input.provider) || !isFreeAllowanceEligible(input)) {
      return unmetered;
    }
    const allowance = await this.freeAllowance.resolvePolicy(input.userId);
    if (allowance === null || !isCappedAllowance(allowance)) {
      return unmetered;
    }
    if (!(await this.isCountedCaller(input.userId, input.provider))) {
      return unmetered;
    }
    const existing = await this.usage.findOpenPaygReservation(input.userId, input.requestId);
    if (existing !== null) {
      return this.reuseHold(existing, input.requestedMaxOutputTokens);
    }
    const attempt = await this.freeAllowance.tryAdmit(input, null, allowance, new Date());
    if (attempt.status === 'SPENT') {
      this.logger.log(
        `enforceCapWhileUnmetered: cap of ${String(attempt.limit)} spent provider=${input.provider}`,
      );
      throw CreditReservationManager.allowanceExhausted(0);
    }
    return attempt.status === 'ADMITTED'
      ? this.persistFreeAllowance(input, attempt.admission)
      : unmetered;
  }

  private async isAdministrator(userId: string): Promise<boolean> {
    const user = await this.users.findUserById(userId);
    return user !== null && user.role === UserRole.ADMIN;
  }

  /** A non-administrator calling a provider the connector policy meters (a credit connector). */
  private async isCountedCaller(userId: string, provider: string): Promise<boolean> {
    if (await this.isAdministrator(userId)) {
      return false;
    }
    const policy = await this.policy.getPolicy();
    return isMeteredProvider(provider, policy, ConnectorPolicyClient.defaultForProvider(provider));
  }

  /**
   * The fallback when the wallet cannot cover the call (an unlimited allowance, or
   * a capped one for a user who HAS purchased credit): take one of the plan's free
   * requests on this credit connector, or throw the ORIGINAL credit refusal, so
   * somebody who bought credit is told to add more, not to upgrade.
   */
  private async admitOnFreeAllowanceOr(
    input: CreditReserveInput,
    rate: PaygRateSnapshot,
    allowance: CreditFreeAllowancePolicy | null,
    refusal: PaygRejectionException,
  ): Promise<PaygReservationOutcome> {
    if (allowance === null) {
      throw refusal;
    }
    const attempt = await this.freeAllowance.tryAdmit(input, rate, allowance, new Date());
    if (attempt.status !== 'ADMITTED') {
      throw refusal;
    }
    return this.persistFreeAllowance(input, attempt.admission);
  }

  private static allowanceExhausted(available: number): PaygRejectionException {
    return new PaygRejectionException(
      BillingErrorCode.PAYG_FREE_ALLOWANCE_EXHAUSTED,
      available,
      null,
    );
  }

  /**
   * Records an admission durably: the usage row (so finalize, release and the
   * sweeper find it) and the audit ledger row. The counter slot is already taken,
   * so any failure here gives it back before rethrowing.
   */
  private async persistFreeAllowance(
    input: CreditReserveInput,
    admission: CreditFreeAllowanceAdmission,
  ): Promise<PaygReservationOutcome> {
    const reservationId = randomUUID();
    const periods = buildPeriodKeys(new Date());
    try {
      await this.usage.createReservation({
        reservationId,
        input: {
          ...buildCreditReservationInput(input, { grantMicroUsd: 0n, purchasedMicroUsd: 0n }),
          // The cost the platform may absorb, so the plan's provider-cost
          // aggregates see free requests too.
          estimatedCostMicroUsd: admission.worstCaseCostMicroUsd,
          isFreeAllowance: true,
        },
        ...periods,
      });
      const wallet = await this.wallets.ensure(input.userId);
      await this.wallets.recordFreeAllowance({
        userId: input.userId,
        walletId: wallet.id,
        reservationId,
        requestId: input.requestId,
        provider: input.provider,
        model: input.model,
        surface: input.surface,
        workflow: input.workflow,
        reason: admission.countsSlot
          ? FREE_ALLOWANCE_LEDGER_REASON_USED
          : FREE_ALLOWANCE_LEDGER_REASON_USED_UNCOUNTED,
      });
    } catch (error) {
      this.logger.error(`persistFreeAllowance: failed — ${(error as Error).message}`);
      await this.freeAllowance.giveBack(
        admission.counter,
        admission.worstCaseCostMicroUsd,
        admission.countsSlot,
      );
      await this.usage.deleteByReservationId(reservationId);
      throw error;
    }
    return {
      metered: true,
      reservationId,
      maxOutputTokens: admission.maxOutputTokens,
      clamped: admission.clamped,
      heldMicroUsd: 0,
      availableAfterMicroUsd: 0,
      freeAllowance: true,
    };
  }

  /**
   * Gives one allowance slot back for a released call (provider error, cancel,
   * timeout sweep). Runs only after `markReleased` reported a row, so a double
   * release returns the slot once. The counter key is the record's own UTC month,
   * so a call released after midnight on the 1st returns to the month it was
   * taken from. A compensating ledger row keeps the audit trail append-only.
   */
  private async returnFreeAllowance(record: WeightedUsageRecord, reason: string): Promise<void> {
    const countsSlot = await this.ledger.findFreeAllowanceCountsSlot(record.reservationId);
    await this.freeAllowance.giveBack(
      {
        userId: record.userId,
        provider: record.provider,
        periodKey: record.monthKey,
      },
      record.estimatedCostMicroUsd,
      countsSlot,
    );
    const wallet = await this.wallets.ensure(record.userId);
    await this.wallets.recordFreeAllowance({
      userId: record.userId,
      walletId: wallet.id,
      reservationId: record.reservationId,
      requestId: record.requestId,
      provider: record.provider,
      model: record.model,
      surface: null,
      workflow: record.workflow,
      reason: `${FREE_ALLOWANCE_LEDGER_REASON_RETURNED}:${reason}`,
    });
  }

  private async commitHold(
    input: CreditReserveInput,
    wallet: UserCreditWallet,
    holdMicroUsd: bigint,
    ceiling: { maxOutputTokens: number; clamped: boolean },
    boughtOnly = false,
  ): Promise<PaygReservationOutcome> {
    const now = new Date();
    const creditPeriodKey = wallet.paidPeriodStartAt?.toISOString();
    const periods = { ...buildPeriodKeys(now), creditPeriodKey };
    const keys = buildQuotaKeys(input.userId, periods);
    const splitNow = async (): Promise<CreditBucketSplit> =>
      boughtOnly
        ? { grantMicroUsd: 0n, purchasedMicroUsd: holdMicroUsd }
        : splitHoldAcrossBuckets(holdMicroUsd, wallet, await this.readOutstanding(keys));
    const takeHold = async (held: CreditBucketSplit): Promise<WeightedReserveResult | null> =>
      this.evalHold(input, wallet, held, keys, now);
    const reservationId = randomUUID();

    let split = await splitNow();
    let outcome = await takeHold(split);
    // The split is read before the atomic step, so holds taken in between can empty the grant under it. Bought
    // credit, or a grant given back since, may still pay: split again, a bounded number of times. A refused try
    // moved no counter, so there is nothing to undo.
    for (
      let tries = 1;
      tries < CREDIT_HOLD_SPLIT_TRIES &&
      outcome?.ok === false &&
      outcome.window === QuotaRejectionWindow.CREDIT_GRANT;
      tries += 1
    ) {
      split = await splitNow();
      outcome = await takeHold(split);
    }
    if (!outcome?.ok) {
      this.logger.warn(
        `commitHold: refused user=${input.userId} window=${outcome === null ? 'PARSE_FAILURE' : outcome.window}`,
      );
      throw new PaygRejectionException(
        BillingErrorCode.PAYG_CREDIT_EXHAUSTED,
        toSafeBalanceNumber(
          availableMicroUsd(
            wallet.grantMicroUsd,
            wallet.purchasedMicroUsd,
            wallet.reservedMicroUsd,
          ),
        ),
        toSafeBalanceNumber(holdMicroUsd),
      );
    }
    await this.persistHold(input, wallet, reservationId, split, periods, keys);
    return CreditReservationManager.grantedOutcome(
      reservationId,
      wallet,
      holdMicroUsd,
      split,
      ceiling,
    );
  }

  /** One atomic try at the hold, with this split. */
  private async evalHold(
    input: CreditReserveInput,
    wallet: UserCreditWallet,
    split: CreditBucketSplit,
    keys: string[],
    now: Date,
  ): Promise<WeightedReserveResult | null> {
    const raw = await this.redis
      .getClient()
      .eval(
        RESERVE_QUOTA_LUA,
        keys.length,
        ...keys,
        ...buildReserveArgv(
          buildCreditLimits(wallet),
          buildCreditReservationInput(input, split),
          now,
          CreditReservationManager.holdTtls(readQuotaCounterTtls(this.tunables), wallet, now),
        ),
      );
    return parseReserveOutcome(raw);
  }

  /** A paid month's grant holds live until that month ends, also when that is in the next calendar month. */
  private static holdTtls(
    ttls: QuotaCounterTtls,
    wallet: UserCreditWallet,
    now: Date,
  ): QuotaCounterTtls {
    if (!wallet.paidPeriodStartAt) {
      return ttls;
    }
    const left = Math.ceil((wallet.grantResetsAt.getTime() - now.getTime()) / 1000);
    return { ...ttls, creditGrantSeconds: Math.max(left, secondsUntilEndOfUtcMonth(now)) };
  }

  /**
   * The durable half. Redis has ALREADY moved by this point, so any failure
   * here has to give the counters back — otherwise a database blip would shrink
   * the user's balance until the sweeper noticed.
   */
  private async persistHold(
    input: CreditReserveInput,
    wallet: UserCreditWallet,
    reservationId: string,
    split: CreditBucketSplit,
    periods: QuotaPeriodKeys,
    keys: string[],
  ): Promise<void> {
    let after: UserCreditWallet;
    try {
      await this.usage.createReservation({
        reservationId,
        // The record names the paid month of its hold, so settle and release find the same counter.
        input: {
          ...buildCreditReservationInput(input, split),
          billingPeriodKey: periods.creditPeriodKey ?? null,
        },
        ...periods,
      });
      after = await this.wallets.applyHold({
        userId: input.userId,
        walletId: wallet.id,
        reservationId,
        requestId: input.requestId,
        provider: input.provider,
        model: input.model,
        surface: input.surface,
        workflow: input.workflow,
        split,
      });
    } catch (error) {
      this.logger.error(`persistHold: failed — ${(error as Error).message}`);
      await this.adjustCounters(keys, split);
      await this.usage.deleteByReservationId(reservationId);
      throw error;
    }
    if (CreditReservationManager.isOverdrawn(after, split)) {
      await this.undoOverdrawnHold(input, after, reservationId, split, keys);
    }
  }

  /**
   * Another call was held AND settled between this call's wallet read and its Redis check, so both admitted the
   * same money. The hold just written returns the wallet as it now is: no extra read on the normal path.
   */
  private static isOverdrawn(after: UserCreditWallet, split: CreditBucketSplit): boolean {
    return (
      after.grantMicroUsd + after.purchasedMicroUsd < after.reservedMicroUsd ||
      (split.grantMicroUsd > 0n && after.grantMicroUsd < split.grantMicroUsd) ||
      (split.purchasedMicroUsd > 0n && after.purchasedMicroUsd < split.purchasedMicroUsd)
    );
  }

  private async undoOverdrawnHold(
    input: CreditReserveInput,
    after: UserCreditWallet,
    reservationId: string,
    split: CreditBucketSplit,
    keys: string[],
  ): Promise<never> {
    this.logger.warn(
      `commitHold: the credit was spent meanwhile, hold undone user=${input.userId}`,
    );
    const released = await this.wallets.applyRelease({
      userId: input.userId,
      walletId: after.id,
      reservationId,
      held: split,
      kind: CreditLedgerKind.RESERVATION_RELEASE,
      reason: CREDIT_HOLD_OVERDRAWN_REASON,
      gate: (tx) => this.usage.markReleased(reservationId, tx),
    });
    // Closed by somebody else meanwhile: that release already gave the counters back.
    if (released !== null) {
      await this.adjustCounters(keys, split);
    }
    const held = split.grantMicroUsd + split.purchasedMicroUsd;
    throw new PaygRejectionException(
      BillingErrorCode.PAYG_CREDIT_EXHAUSTED,
      toSafeBalanceNumber(
        availableMicroUsd(
          after.grantMicroUsd,
          after.purchasedMicroUsd,
          after.reservedMicroUsd - held,
        ),
      ),
      toSafeBalanceNumber(held),
    );
  }

  // ── settlement ────────────────────────────────────────────────────────────

  /** `null` when the hold was no longer RESERVED: nothing moved. */
  private async settle(
    record: WeightedUsageRecord,
    actualMicroUsd: bigint,
    attribution: { surface: string | null; workflow: string | null } | null,
    gate: CreditStateGate,
  ): Promise<CreditSettlement | null> {
    const wallet = await this.wallets.ensure(record.userId);
    // `attribution` is carried forward from the RESERVATION row (read once, in
    // finalize): the durable reservation record has no surface column, and a
    // CONSUMPTION line that cannot say where the money went is the line a
    // customer disputes.
    const settlement = await this.wallets.applySettlement({
      userId: record.userId,
      walletId: wallet.id,
      reservationId: record.reservationId,
      held: CreditReservationManager.heldSplit(record),
      actualMicroUsd,
      provider: record.provider,
      model: record.model,
      surface: attribution?.surface ?? null,
      workflow: attribution?.workflow ?? record.workflow,
      gate,
    });
    if (settlement === null) {
      return null;
    }
    this.logger.log(
      `settle: reservation=${record.reservationId} charged=${settlement.chargedMicroUsd.toString()}`,
    );
    await this.releaseCounters(record);
    // Fire-and-forget: the money has already moved and the user already has
    // their answer. A broker hiccup must not turn a successful settlement into
    // a failed request. `publishBalanceState` swallows its own errors.
    void this.events.publishBalanceState(record.userId, settlement);
    return settlement;
  }

  private async claimRecord(
    reservationId: string,
    operation: string,
  ): Promise<WeightedUsageRecord | null> {
    const record = await this.usage.findByReservationId(reservationId);
    // An open hold that is not PAYG is a platform-paid cost record; a settled one is left alone.
    if (record === null || (!record.isPayg && record.state !== WeightedUsageState.RESERVED)) {
      this.logger.warn(`${operation}: unknown or closed non-PAYG reservation ${reservationId}`);
      return null;
    }
    return record;
  }

  // ── Redis counters ────────────────────────────────────────────────────────

  private async readOutstanding(keys: string[]): Promise<CreditBucketSplit> {
    const holdKeys = creditHoldKeys(keys);
    try {
      const [grant, purchased] = await this.redis
        .getClient()
        .mget(holdKeys.grant, holdKeys.purchased);
      return {
        // ioredis types an MGET slot as possibly `undefined`; a missing counter
        // and an absent key mean the same thing here — nothing is held.
        grantMicroUsd: parseHoldCounter(grant ?? null),
        purchasedMicroUsd: parseHoldCounter(purchased ?? null),
      };
    } catch (error) {
      // Best effort. A failed read only makes the split more grant-heavy; the
      // Lua check still refuses an over-draw, so this cannot hand out money.
      this.logger.warn(
        `readOutstanding: could not read hold counters — ${(error as Error).message}`,
      );
      return { grantMicroUsd: 0n, purchasedMicroUsd: 0n };
    }
  }

  /**
   * Clears the Redis hold counters for a settled or released reservation.
   *
   * Always the FULL held amount, never the actual spend: the counters track
   * outstanding holds, and settled spend has already been subtracted from the
   * wallet in Postgres. Reconciling both would charge the same dollars twice.
   */
  private async releaseCounters(record: WeightedUsageRecord): Promise<void> {
    const keys = buildQuotaKeys(record.userId, {
      dayKey: record.dayKey,
      weekKey: record.weekKey,
      monthKey: record.monthKey,
      creditPeriodKey: record.billingPeriodKey ?? undefined,
    });
    await this.adjustCounters(keys, CreditReservationManager.heldSplit(record));
  }

  private async adjustCounters(keys: string[], split: CreditBucketSplit): Promise<void> {
    await this.redis
      .getClient()
      .eval(
        ADJUST_QUOTA_LUA,
        keys.length,
        ...keys,
        ...buildAdjustArgv(buildCreditReleaseDeltas(split)),
      );
  }

  // ── outcome shaping ───────────────────────────────────────────────────────

  private static heldSplit(record: WeightedUsageRecord): CreditBucketSplit {
    return {
      grantMicroUsd: record.creditGrantMicroUsd,
      purchasedMicroUsd: record.creditPurchasedMicroUsd,
    };
  }

  private static grantedOutcome(
    reservationId: string,
    wallet: UserCreditWallet,
    holdMicroUsd: bigint,
    split: CreditBucketSplit,
    ceiling: { maxOutputTokens: number; clamped: boolean },
  ): PaygReservationOutcome {
    return {
      metered: true,
      reservationId,
      maxOutputTokens: ceiling.maxOutputTokens,
      clamped: ceiling.clamped,
      heldMicroUsd: toSafeBalanceNumber(split.grantMicroUsd + split.purchasedMicroUsd),
      availableAfterMicroUsd: toSafeBalanceNumber(
        availableMicroUsd(
          wallet.grantMicroUsd,
          wallet.purchasedMicroUsd,
          wallet.reservedMicroUsd + holdMicroUsd,
        ),
      ),
    };
  }

  /**
   * The answer a retried request gets.
   *
   * Reuses the SAME hold instead of taking a second one — that is what makes
   * `reserve` idempotent on `(userId, requestId)`. The ceiling is capped again
   * at what was asked for, so a retry can never widen the original budget.
   */
  private async reuseHold(
    record: WeightedUsageRecord,
    requestedMaxOutputTokens: number,
  ): Promise<PaygReservationOutcome> {
    if (record.isFreeAllowance) {
      return {
        metered: true,
        reservationId: record.reservationId,
        maxOutputTokens: requestedMaxOutputTokens,
        clamped: false,
        heldMicroUsd: 0,
        availableAfterMicroUsd: 0,
        freeAllowance: true,
      };
    }
    const balances = await this.wallets.getBalances(record.userId);
    return {
      metered: true,
      reservationId: record.reservationId,
      maxOutputTokens: requestedMaxOutputTokens,
      clamped: false,
      heldMicroUsd: toSafeBalanceNumber(
        record.creditGrantMicroUsd + record.creditPurchasedMicroUsd,
      ),
      availableAfterMicroUsd: toSafeBalanceNumber(balances.availableMicroUsd),
    };
  }
}
