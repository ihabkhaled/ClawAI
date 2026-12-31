import { HttpStatus, Injectable, Logger, Optional } from '@nestjs/common';

import { resolveQuotaHeadroom } from '../utilities/quota-headroom.utility';
import { tokenDetails } from '../utilities/token-details.utility';
import {
  PROVIDER_COST_ERROR_CODE,
  PROVIDER_COST_ERROR_MESSAGE,
  QUOTA_WINDOW_ERROR_CODE,
  QUOTA_WINDOW_MESSAGE,
} from '../constants/quota-window-error.constants';
import {
  type BoughtCreditOptions,
  describeEntitlementsFailure,
  EntitlementsAdapter,
  EntitlementsRequestError,
  type FeatureReservation,
  type FeatureSettlementDetails,
  type FeatureSettlementOutcome,
  type FileTryRefund,
  type FileTryTurn,
  hasPermission,
  hasPlanFeature,
  isCostClassOpen,
  isModelAllowedForUsage,
  isModelHiddenByPlan,
  isModelRefusedByPlanRow,
  isModelUnlockedByCredit,
  isPaygCreditExhaustedError,
  keepFeatureLease,
  ModelUsageType,
  type PaygFinalizeCalls,
  type PaygFinalizeUsage,
  type PaygHold,
  PaygMeter,
  type PaygPlatformCostInput,
  type PaygReleaseReason,
  type PaygReserveInput,
  type PlanFeature,
  type ResearchUsageFeature,
  type ReservedFeature,
  resolvePlanLimit,
  type UserEntitlements,
} from '@claw/shared-entitlements';
import {
  BillingErrorCode,
  DeepResearchJobSize,
  type ModelCostClass,
  type PaygFinalizeOutcome,
  PaygSurface,
  Permission,
  PlanModelAccessMode,
  QuotaWindow,
} from '@claw/shared-types';
import { CachedSettingsReader } from '@claw/shared-settings';
import {
  estimateTextTokens,
  mediaPriceConnector,
  mediaProviderAliases,
} from '@claw/shared-utilities';
import { ModelCapabilityClient } from '../clients/model-capability.client';
import { ModelExposureClient } from '../clients/model-exposure.client';
import type { LocalModelsAvailability } from '../types/local-models-availability.types';
import { MediaCapabilityState } from '../../../common/enums/media-capability-state.enum';
import {
  HIGHLIGHT_PICK_NOT_ALLOWED_CODE,
  HIGHLIGHT_PICK_NOT_PRICED_CODE,
  HIGHLIGHT_PICK_NOT_VISION_CODE,
} from '../constants/internal-generate.constants';
import { costClassKey } from '../utilities/model-cost-class-key.utility';
import { ollamaCloudPricePairs, shownCostClass } from '../utilities/model-cost-band.utility';
import { ModelAuthorizationDenialReason } from '../enums/model-authorization-denial-reason.enum';
import { ModelAuthorizationMetricsService } from './model-authorization-metrics.service';
import { AppConfig } from '../../../app/config/app.config';
import { isGenerationProvider } from '../utilities/generation-provider.utility';
import {
  ENTITLEMENTS_TIMEOUT_MS,
  OLLAMA_CONNECTOR_PROVIDER,
  OLLAMA_PROVIDER,
} from '../../../common/constants';
import { toEntitlementsException } from '../../../common/utilities/entitlements-error.utility';
import { recordGet } from '../../../common/utilities/record-lookup.utility';
import { BusinessException } from '../../../common/errors';
import {
  PAYG_CREDIT_ERROR_MESSAGES,
  PAYG_CREDIT_FALLBACK_ERROR_MESSAGE,
} from '../constants/payg.constants';
import {
  type HighlightPickAccessOptions,
  type ModelAccessEntry,
  type SendMessageAccessOptions,
} from '../types/access-control.types';
import { computeDefaultMaxTokensForProvider } from '../constants/output-token-bounds.constants';
import type { PaygOrchestrationCall, PaygOrchestrationUsage } from '../types/payg.types';
import {
  isCostFreeRuntimeProvider,
  isPaygExemptProvider,
  normalizePaygProvider,
} from '../utilities/payg-metering.utility';
import { isMediaPickLocked, priceProviderOf } from '../utilities/media-pick-access.utility';
import { MIN_USEFUL_OUTPUT_TOKENS } from '../../../common/constants/quota-headroom.constants';
import { LabModelRole } from '../../../common/enums/lab-model-role.enum';
import type { PlanCallInputLimits } from '../types/plan-call-input-limits.types';
import {
  LAB_MODEL_NOT_ALLOWED_CODE,
  LAB_MODEL_NOT_ALLOWED_MESSAGE,
  LAB_RUN_BUDGET_EXHAUSTED_CODE,
  LAB_RUN_BUDGET_EXHAUSTED_MESSAGE,
  LAB_RUN_MAX_MODEL_CALLS,
  LAB_RUN_MAX_TOKENS,
  LAB_RUN_STOPPED_CODE,
  LAB_RUN_STOPPED_MESSAGE,
} from '../constants/lab-run.constants';
import type {
  LabCallAdmission,
  LabCallAdmissionInput,
  LabModelTarget,
  LabRunState,
  QuotaRoomRequest,
} from '../types/lab-run.types';
import { isLocalLabProvider } from '../utilities/lab-model-target.utility';
import { isLocalRuntimeProvider } from '../utilities/local-runtime-model.utility';
import { currentClientKind } from '../utilities/client-surface.utility';
import { holdForAnswer, thinkingOutsideLimit } from '../utilities/thinking-hold.utility';
import { chatSettingsRegistry } from '../../tunable-settings/settings/chat.settings';
import { readChatSetting } from '../../tunable-settings/utilities/chat-setting-reader.utility';
import { claimTurnCharge } from '../utilities/turn-charge.utility';
import { toCreditGuardMode } from '../utilities/credit-guard.utility';
import type { CreditGuardFacts } from '../types/credit-fallback.types';
import { TurnChargeKind } from '../enums/turn-charge-kind.enum';
import { currentLabRun, isLabRunStopped } from '../utilities/lab-run.utility';
import { UnbilledThinkingClient } from '../clients/unbilled-thinking.client';
import type { UnbilledThinkingCall } from '../types/unbilled-thinking.types';
import { currentCreditTurn, withPlanFeaturesOff } from '../utilities/credit-turn.utility';

// Backend enforcement of plan model-access + daily token quota + plan-level
// feature gates at the chat entry point. Fail-OPEN on entitlement-service
// errors so an auth outage never takes chat down — the auth-service itself is
// the hard source of truth and blocks anything truly forbidden once reachable.
@Injectable()
export class AccessControlService {
  private readonly logger = new Logger(AccessControlService.name);
  private readonly adapter: EntitlementsAdapter;
  private readonly exposure = new ModelExposureClient();
  private readonly capabilities = new ModelCapabilityClient();
  private readonly metrics = new ModelAuthorizationMetricsService();
  private readonly unbilledThinking = new UnbilledThinkingClient();
  // Tokens each user's lab calls on this replica may still use, until their usage is recorded.
  private readonly labTokensInFlight = new Map<string, number>();

  constructor(
    private readonly payg: PaygMeter,
    // Optional so the specs that build this by hand keep their shape; without it the registry defaults apply.
    @Optional() private readonly settings?: CachedSettingsReader,
  ) {
    this.adapter = new EntitlementsAdapter({
      authServiceUrl: AppConfig.get().AUTH_SERVICE_URL,
      serviceToken: AppConfig.get().INTER_SERVICE_AUTH_TOKEN,
      timeoutMs: ENTITLEMENTS_TIMEOUT_MS,
    });
  }

  // ── PAYG credit ───────────────────────────────────────────────────────────
  //
  // There is deliberately NO `assertPaygCreditAvailable` pre-check. The
  // reservation IS the gate: a separate "do you have enough?" call answers a
  // question that is already stale by the time the provider is dialled, and two
  // gates disagreeing is how a user gets refused with one error code and
  // charged under another. Everything below is the single gate, plus the one
  // place a refusal becomes an HTTP status.

  /**
   * Places the hold that authorizes one provider call.
   *
   * @throws BusinessException 402 when the meter refuses. Mapped here rather
   * than in each of the fifteen call sites so every surface answers a refusal
   * with the same status and the same machine code — the frontend renders one
   * "add credit" notice, not fifteen.
   */
  async reserveCredit(input: PaygReserveInput): Promise<PaygHold> {
    await this.assertLocalCallStaysInWindow(input);
    const clientKind = currentClientKind();
    const room = thinkingOutsideLimit(input)
      ? readChatSetting(this.settings, chatSettingsRegistry.settings.grokThinkingHoldTokens)
      : 0;
    const roomy =
      room === 0
        ? input
        : { ...input, requestedMaxOutputTokens: input.requestedMaxOutputTokens + room };
    try {
      // The app goes along for the usage row (analytics only; auth never prices on it).
      const hold = await this.payg.reserve(
        clientKind === undefined ? roomy : { ...roomy, clientKind },
      );
      return room === 0 ? hold : holdForAnswer(hold, input.requestedMaxOutputTokens);
    } catch (error: unknown) {
      throw this.toCreditException(error);
    }
  }

  /**
   * reserve -> run -> finalize, around one orchestration-mode provider call.
   *
   * The nine advanced labs POST straight to ollama-service instead of going
   * through the chat chokepoint, so this is their equivalent of it. `run` is
   * handed the hold and MUST send `hold.maxOutputTokens` whenever the meter
   * clamped, never the ceiling it asked for. A throw releases and re-raises:
   * the user got no answer, so the money goes back.
   */
  async meterOrchestrationCall<T>(
    call: PaygOrchestrationCall,
    run: (hold: PaygHold) => Promise<T>,
    usageOf: (result: T) => PaygOrchestrationUsage,
  ): Promise<T> {
    const promptTokens = estimateTextTokens(call.promptText);
    const hold = await this.reserveCredit({
      userId: call.userId,
      requestId: call.requestId,
      provider: normalizePaygProvider(call.provider),
      model: call.model,
      surface: PaygSurface.ORCHESTRATION,
      workflow: call.workflow,
      promptTokens,
      cachedPromptTokens: 0,
      requestedMaxOutputTokens:
        call.requestedMaxOutputTokens ??
        computeDefaultMaxTokensForProvider(call.provider, promptTokens),
    });
    let result: T;
    try {
      result = await run(hold);
    } catch (error: unknown) {
      await this.releaseCredit(hold, 'PROVIDER_ERROR');
      throw error;
    }
    const usage = usageOf(result);
    // Local runtimes report no cache hit and no reasoning split, so both are a
    // measured zero here rather than an unknown.
    await this.finalizeCredit(hold, { ...usage, cachedPromptTokens: 0, reasoningTokens: 0 });
    return result;
  }

  /**
   * Settles a hold against measured usage. Never throws; the answer is already
   * delivered.
   *
   * Returns what auth-service reported about the settlement, or `undefined`
   * when there is nothing to report (an unmetered hold, a failed request, an
   * auth-service that predates the reply). Callers that only settle ignore it;
   * the one that shows a cost must pass it through `paygDisclosableCost`.
   *
   * A routed turn run again after a restart gives its hold back instead, for
   * as many settlements as an earlier run already made (ADR-286).
   */
  async finalizeCredit(
    hold: PaygHold,
    usage: PaygFinalizeUsage,
    calls?: PaygFinalizeCalls,
  ): Promise<PaygFinalizeOutcome | undefined> {
    const claim = hold.metered ? claimTurnCharge(TurnChargeKind.CREDIT) : null;
    if (claim !== null && !(await claim)) {
      this.logger.warn('finalizeCredit: already charged before a restart; the hold goes back');
      await this.releaseCredit(hold, 'CANCELLED');
      return undefined;
    }
    return this.payg.finalize(hold, usage, calls);
  }

  /**
   * Records a vendor tool fee toward the user's monthly money limit when no hold carries it (charging off).
   * Never throws; the same record is sent once more when auth-service did not answer.
   */
  async recordVendorToolFee(fee: PaygPlatformCostInput): Promise<void> {
    let result = await this.payg.recordPlatformCost(fee);
    if (result.status === 'KEEP') {
      result = await this.payg.recordPlatformCost(fee);
    }
    if (result.status !== 'RECORDED' && result.status !== 'ALREADY_RECORDED') {
      this.logger.warn(`recordVendorToolFee: not recorded status=${result.status}`);
    }
  }

  /** Gives a hold back when the user never received anything for it. */
  async releaseCredit(hold: PaygHold, reason: PaygReleaseReason): Promise<void> {
    await this.payg.release(hold, reason);
  }

  /**
   * Turns a meter refusal into the 402 the frontend knows how to render.
   *
   * Anything that is not a credit refusal is returned untouched — swallowing a
   * provider fault into a payment error would tell a user to buy credit they do
   * not need.
   */
  toCreditException(error: unknown): unknown {
    if (!isPaygCreditExhaustedError(error)) {
      return error;
    }
    this.logger.warn(
      `toCreditException: PAYG refused — code=${error.errorCode} available=${String(error.availableMicroUsd)}`,
    );
    return new BusinessException(
      recordGet(PAYG_CREDIT_ERROR_MESSAGES, error.errorCode) ?? PAYG_CREDIT_FALLBACK_ERROR_MESSAGE,
      error.errorCode,
      HttpStatus.PAYMENT_REQUIRED,
    );
  }

  // Throws 403 if a manually-selected model is not in the user's plan, 403 if
  // a required plan feature is locked, or 429 if a token window or the plan's monthly usage limit is used up.
  // ADMIN / unlimited / unrestricted pass. Returns the resolved entitlements
  // (or null when failing open) so the caller can forward allowedModels to the
  // router for AUTO-mode gating.
  /**
   * A local model costs no credit, so bought credit never carries it past a token window: with the flag set it
   * is checked here against the windows alone. Cloud calls are paid, and checked, by auth-service.
   */
  private async assertLocalCallStaysInWindow(input: PaygReserveInput): Promise<void> {
    if (!isCostFreeRuntimeProvider(input.provider)) {
      return;
    }
    // Auth unreachable: the gate that admitted this answer already failed closed, so this second look steps aside.
    // An ended trial is not an outage: no hold would stop this call, so it is refused here.
    const ent = await this.resolve(input.userId).catch((error: unknown) => {
      if (error instanceof BusinessException && error.code === 'PLAN_TRIAL_EXPIRED') {
        throw error;
      }
      return null;
    });
    // A local model takes no credit hold at all, so bought credit never carries an ended trial to one.
    this.assertNotCarriedToLocal(input.provider);
    if (ent?.quota.boughtCreditContinues === true) {
      const quota = { ...ent.quota, boughtCreditContinues: false };
      this.assertQuotaRemaining({ ...ent, quota }, input.userId, input.promptTokens);
    }
  }

  private assertNotCarriedToLocal(provider: string | undefined): void {
    if (
      provider !== undefined &&
      currentCreditTurn()?.carried === true &&
      isCostFreeRuntimeProvider(provider)
    ) {
      throw new BusinessException('Plan trial expired', 'PLAN_TRIAL_EXPIRED', HttpStatus.FORBIDDEN);
    }
  }

  // A model with no provider would skip every model check while routing guesses the provider and runs it.
  private assertModelNamesProvider(
    ent: UserEntitlements,
    userId: string,
    opts: SendMessageAccessOptions,
  ): void {
    if (!opts.model || opts.provider || ent.isAdmin) {
      return;
    }
    this.logger.warn(`assertCanSendMessage: model without provider user=${userId} ${opts.model}`);
    this.metrics.recordDenied(ModelAuthorizationDenialReason.PLAN, 0);
    throw new BusinessException(
      'The selected model is not available',
      'MODEL_NOT_EXPOSED',
      HttpStatus.FORBIDDEN,
    );
  }

  async assertCanSendMessage(
    userId: string,
    opts: SendMessageAccessOptions = {},
  ): Promise<UserEntitlements> {
    const ent = await this.resolve(userId);
    this.assertNotCarriedToLocal(opts.provider);
    if (opts.requireFeature !== undefined) {
      this.assertFeaturesEnabled(ent, opts.requireFeature, userId);
    }
    if (opts.requirePermission !== undefined) {
      this.assertPermissionGranted(ent, opts.requirePermission, userId);
    }
    this.assertModelNamesProvider(ent, userId, opts);
    if (opts.provider && opts.model) {
      // Timed as one decision because that is what the caller waits on: the
      // plan check is local, the exposure check is a network hop, and only the
      // sum tells you what the gate costs a message.
      const startedAt = Date.now();
      try {
        await this.assertModelAllowed(ent, opts.provider, opts.model, userId);
      } catch (error) {
        this.metrics.recordDenied(ModelAuthorizationDenialReason.PLAN, Date.now() - startedAt);
        throw error;
      }
      try {
        await this.assertModelExposed(opts.provider, opts.model, userId);
      } catch (error) {
        this.metrics.recordDenied(ModelAuthorizationDenialReason.EXPOSURE, Date.now() - startedAt);
        throw error;
      }
      this.metrics.recordAllowed(Date.now() - startedAt);
    }
    this.assertQuotaRemaining(ent, userId, opts.promptTokens ?? 0);
    return ent;
  }

  /**
   * The gate of one Highlight Studio pick, on every call (the caller is never trusted to have
   * checked): the send gate (plan access as a chosen model, exposure, quota), the plan's compare
   * access, a published price of the model's own (a stand-in rate is not one) and, when images are
   * sent, a model that is not known to be blind. Never substitutes another model.
   */
  async assertCanUseHighlightPick(userId: string, pick: HighlightPickAccessOptions): Promise<void> {
    const { provider, model, promptTokens } = pick;
    if (isGenerationProvider(provider)) {
      throw this.highlightPickRefusal(HIGHLIGHT_PICK_NOT_ALLOWED_CODE, userId, provider, model);
    }
    const ent = await this.assertCanSendMessage(userId, { provider, model, promptTokens });
    await this.assertHighlightPickFacts(ent, userId, pick, { honourBoughtCredit: true });
  }

  /**
   * The same gate for a call the platform pays (a Free Highlight job): the user's plan must still allow the
   * model as a chosen and a compared one, and ClawAI must offer it, price it and see with it. No quota is read:
   * the user pays nothing. Every plan or exposure refusal answers HIGHLIGHT_MODEL_NOT_ALLOWED. Fails closed:
   * unreadable entitlements throw, and an ended trial keeps its own code.
   */
  async assertCanUsePlatformHighlightPick(
    userId: string,
    pick: HighlightPickAccessOptions,
  ): Promise<void> {
    const { provider, model } = pick;
    if (isGenerationProvider(provider)) {
      throw this.highlightPickRefusal(HIGHLIGHT_PICK_NOT_ALLOWED_CODE, userId, provider, model);
    }
    const ent = await this.resolve(userId);
    try {
      await this.assertModelAllowed(ent, provider, model, userId, undefined, {});
      await this.assertModelExposed(provider, model, userId);
    } catch (error: unknown) {
      if (error instanceof BusinessException && error.getStatus() === 403) {
        throw this.highlightPickRefusal(HIGHLIGHT_PICK_NOT_ALLOWED_CODE, userId, provider, model);
      }
      throw error;
    }
    await this.assertHighlightPickFacts(ent, userId, pick);
  }

  private async assertHighlightPickFacts(
    ent: UserEntitlements,
    userId: string,
    pick: HighlightPickAccessOptions,
    credit: BoughtCreditOptions = {},
  ): Promise<void> {
    const { provider, model, hasImages } = pick;
    const costClass =
      ent.modelAccessMode === PlanModelAccessMode.ALLOW_COST_CLASSES
        ? ((await this.exposure.getCostClass(mediaPriceConnector(provider), model)) ?? undefined)
        : undefined;
    if (
      isMediaPickLocked(ent, provider) ||
      !isModelAllowedForUsage(ent, provider, model, ModelUsageType.COMPARE, costClass, credit)
    ) {
      throw this.highlightPickRefusal(HIGHLIGHT_PICK_NOT_ALLOWED_CODE, userId, provider, model);
    }
    if (!(await this.exposure.hasPublishedPrice(provider, model))) {
      throw this.highlightPickRefusal(HIGHLIGHT_PICK_NOT_PRICED_CODE, userId, provider, model);
    }
    if (
      hasImages &&
      (await this.capabilities.resolve(provider, model)).vision === MediaCapabilityState.UNSUPPORTED
    ) {
      throw this.highlightPickRefusal(
        HIGHLIGHT_PICK_NOT_VISION_CODE,
        userId,
        provider,
        model,
        HttpStatus.UNPROCESSABLE_ENTITY,
      );
    }
  }

  /**
   * The gate of one connector model a lab will call: plan access (chosen-model and compare access, or judge
   * access, with the cost class), exposure, the token quota for `promptTokens`, and a published price of the
   * model's own when the provider is metered (a stand-in rate is not one). Local runtimes are not checked;
   * generation providers are gated and billed by their own service. Never substitutes another model.
   */
  async assertCanUseLabModel(
    userId: string,
    target: LabModelTarget,
    promptTokens = 0,
    requireOwnPrice = true,
  ): Promise<void> {
    const { provider, model, role } = target;
    if (isLocalLabProvider(provider) || isGenerationProvider(provider)) {
      return;
    }
    const isJudge = role === LabModelRole.JUDGE;
    const ent = await this.assertCanSendMessage(
      userId,
      isJudge ? { promptTokens } : { provider, model, promptTokens },
    );
    const usage = isJudge ? ModelUsageType.JUDGE : ModelUsageType.COMPARE;
    await this.assertPlanAllowsUsage(ent, target, usage);
    if (isJudge) {
      await this.assertModelExposed(provider, model, userId);
    }
    if (requireOwnPrice) {
      await this.assertLabModelPriced(userId, provider, model);
    }
  }

  /**
   * The gate of a judge or critic model the USER picked for a normal chat: judge plan access (with the cost
   * class) and exposure. No price rule of its own: the credit hold still refuses a model it cannot price, and a
   * stand-in rate bills as it did before. No quota check: the review runs after the answer it was admitted with. Local runtimes are not checked. A model the platform picks (the
   * local default judge, the automatic critic) must never be passed here: it is not the user's choice and has to
   * work on every plan. Fails closed when entitlements cannot be read.
   */
  async assertCanUsePickedReviewModel(
    userId: string,
    picked: { provider: string; model: string },
  ): Promise<void> {
    const { provider, model } = picked;
    if (isLocalLabProvider(provider) || isGenerationProvider(provider)) {
      return;
    }
    const ent = await this.resolve(userId);
    const target = { provider, model, role: LabModelRole.JUDGE };
    await this.assertPlanAllowsUsage(ent, target, ModelUsageType.JUDGE);
    await this.assertModelExposed(provider, model, userId);
  }

  /** The models installed on this server's own runtimes, from the same lists a send is checked against. */
  async listLocalModels(): Promise<LocalModelsAvailability> {
    return this.exposure.localAvailability();
  }

  /**
   * The gate of a local model the user picked for a lab or as a lab's judge or critic: installed on this server and
   * allowed by the plan as that use, its cost class asked under the catalog name routing prices it by. No price rule
   * and no quota check here (the run's admission counts quota). The platform's own local picks never come here.
   */
  async assertCanUsePickedLocalModel(userId: string, target: LabModelTarget): Promise<void> {
    const ent = await this.resolve(userId);
    const usage =
      target.role === LabModelRole.JUDGE ? ModelUsageType.JUDGE : ModelUsageType.COMPARE;
    await this.assertPlanAllowsUsage(ent, target, usage);
    await this.assertModelExposed(target.provider, target.model, userId);
  }

  /**
   * Whether the platform may spend this user's allowance or credit on a reviewer IT picks (the automatic critic,
   * owner decision 2026-11-30). Checked like a user pick, and stricter: judge access with the cost class,
   * exposure (installed, for a local one), a published price of the model's own, and, on a plan with a price
   * limit (Free), not above it, so no automatic review ever draws credit the plan does not cover. Any doubt,
   * unreadable entitlements included, is a no.
   */
  async mayPlatformReviewWith(
    userId: string,
    picked: { provider: string; model: string },
  ): Promise<boolean> {
    const { provider, model } = picked;
    try {
      if (isLocalRuntimeProvider(provider)) {
        await this.assertCanUsePickedLocalModel(userId, {
          provider,
          model,
          role: LabModelRole.JUDGE,
        });
        return true;
      }
      await this.assertCanUsePickedReviewModel(userId, picked);
      // A model only bought credit opens is the user's own pick, never the platform's (ADR-350).
      if (isModelUnlockedByCredit(await this.resolve(userId), provider, model)) {
        return false;
      }
      if (isPaygExemptProvider(provider)) {
        return true;
      }
      if (!(await this.exposure.hasPublishedPrice(provider, model))) {
        return false;
      }
      const cap = (await this.resolve(userId)).freeCreditMaxModelOutputMicroUsd;
      if (typeof cap !== 'number') {
        return true;
      }
      const above = await this.exposure.getModelsAboveFreeCap([picked], cap);
      return above.size === 0;
    } catch (error: unknown) {
      this.logger.log(
        `mayPlatformReviewWith: ${provider}/${model} not used for user=${userId} - ${error instanceof Error ? error.message : 'unknown'}`,
      );
      return false;
    }
  }

  private async assertPlanAllowsUsage(
    ent: UserEntitlements,
    target: LabModelTarget,
    usage: ModelUsageType,
  ): Promise<void> {
    const { provider, model } = target;
    const costClass =
      ent.modelAccessMode === PlanModelAccessMode.ALLOW_COST_CLASSES
        ? ((await this.exposure.getCostClass(priceProviderOf(provider), model)) ?? undefined)
        : undefined;
    if (
      !isMediaPickLocked(ent, provider) &&
      isModelAllowedForUsage(ent, provider, model, usage, costClass, {
        honourBoughtCredit: true,
      })
    ) {
      return;
    }
    this.logger.warn(`model not on plan user=${ent.userId} ${provider}/${model} usage=${usage}`);
    throw new BusinessException(
      LAB_MODEL_NOT_ALLOWED_MESSAGE,
      LAB_MODEL_NOT_ALLOWED_CODE,
      HttpStatus.FORBIDDEN,
    );
  }

  private async assertLabModelPriced(
    userId: string,
    provider: string,
    model: string,
  ): Promise<void> {
    if (
      isPaygExemptProvider(provider) ||
      (await this.exposure.hasPublishedPrice(provider, model))
    ) {
      return;
    }
    this.logger.warn(`lab model has no published price user=${userId} ${provider}/${model}`);
    throw new BusinessException(
      recordGet(PAYG_CREDIT_ERROR_MESSAGES, BillingErrorCode.PAYG_MODEL_UNPRICED) ??
        PAYG_CREDIT_FALLBACK_ERROR_MESSAGE,
      BillingErrorCode.PAYG_MODEL_UNPRICED,
      HttpStatus.PAYMENT_REQUIRED,
    );
  }

  /**
   * Admits one lab model call at the chokepoint, before any hold: not stopped, the target allowed (once per
   * run), the token quota counting the user's lab calls still in flight on this replica, and the run's call
   * and token ceilings. The returned output ceiling must be sent to the provider, and `settle` must be called.
   *
   * The quota read fails open, like `resolveOutputCeiling`; the target check fails closed.
   */
  async admitLabCall(input: LabCallAdmissionInput): Promise<LabCallAdmission> {
    const run = currentLabRun();
    if (isLabRunStopped(run)) {
      throw new BusinessException(
        LAB_RUN_STOPPED_MESSAGE,
        LAB_RUN_STOPPED_CODE,
        HttpStatus.CONFLICT,
      );
    }
    await this.assertLabTargetOnce(run, input);
    const entitlements = await this.resolve(input.userId).catch(() => null);
    // No await from here: the read of what is in flight and the claim must not be split.
    return this.takeLabRoom(run, entitlements, input);
  }

  /**
   * Admits one coding-agent (Runtime V2) model call at the chokepoint, before
   * any hold, on the same terms as a web send (shared-meter M1.2): every quota
   * window, the prompt counted first, the output ceiling sized to what is left,
   * and the same in-flight count the labs use. `settle` must be called.
   *
   * Unlike a lab call it fails closed, as the web send's own gate does: an
   * unreadable allowance calls no model, and an expired trial keeps its reason.
   * The model's plan access is checked when the run is admitted and routed.
   */
  async admitAgentCall(input: QuotaRoomRequest): Promise<LabCallAdmission> {
    const entitlements = await this.resolve(input.userId);
    // No await from here: the read of what is in flight and the claim must not be split.
    return this.takeLabRoom(undefined, entitlements, input);
  }

  /**
   * The plan check of a model ROUTING chose for an AUTO agent run, made once
   * more before it is called. The cost class is asked under the name routing
   * priced it by: a `local-ollama` pick is the catalog's `OLLAMA` row, and
   * routing has no price under `local-ollama`.
   */
  async assertRoutedAgentModel(
    userId: string,
    provider: string,
    model: string,
    credit: BoughtCreditOptions = { honourBoughtCredit: true },
  ): Promise<void> {
    const ent = await this.resolve(userId);
    const costProvider = provider === OLLAMA_PROVIDER ? OLLAMA_CONNECTOR_PROVIDER : provider;
    await this.assertModelAllowed(ent, provider, model, userId, costProvider, credit);
  }

  /**
   * The models of a platform-made list this user's plan includes, in the same order: who writes a file, which
   * picture model a follow-up moves to. Bought credit opens a model only for the user who names it, so it is not
   * read here. Fails closed: unreadable entitlements throw.
   */
  async allowedAutomaticModels<T extends { provider: string; model: string }>(
    userId: string,
    models: readonly T[],
  ): Promise<T[]> {
    if (models.length === 0) {
      return [];
    }
    const ent = await this.resolve(userId);
    const allowed = await Promise.all(
      models.map(({ provider, model }) =>
        this.isModelOnPlan(ent, provider, model, priceProviderOf(provider), {}),
      ),
    );
    return models.filter((_, index) => allowed.at(index) === true);
  }

  /** The user's live entitlements. Throws what every plan gate throws, an expired trial included. */
  async entitlementsFor(userId: string): Promise<UserEntitlements> {
    return this.resolve(userId);
  }

  private async assertLabTargetOnce(
    run: LabRunState | undefined,
    input: LabCallAdmissionInput,
  ): Promise<void> {
    if (input.helper) {
      return;
    }
    const { provider, model, role } = input.target;
    const key = `${role}|${provider}|${model}`;
    if (run?.admittedTargets.has(key) === true) {
      return;
    }
    await this.assertCanUseLabModel(input.userId, input.target, 0, run?.requireOwnPrice ?? true);
    run?.admittedTargets.add(key);
  }

  private takeLabRoom(
    run: LabRunState | undefined,
    entitlements: UserEntitlements | null,
    input: QuotaRoomRequest,
  ): LabCallAdmission {
    const { userId, promptTokens, requestedMaxOutputTokens } = input;
    const inFlight = this.labTokensInFlight.get(userId) ?? 0;
    const quotaCeiling = this.labQuotaCeiling(entitlements, userId, promptTokens + inFlight);
    const ceiling = Math.min(
      requestedMaxOutputTokens,
      quotaCeiling ?? requestedMaxOutputTokens,
      this.labRunRoom(run, userId, promptTokens),
    );
    const held = promptTokens + ceiling;
    this.labTokensInFlight.set(userId, inFlight + held);
    if (run !== undefined) {
      run.calls += 1;
      run.heldTokens += held;
    }
    let settled = false;
    return {
      maxOutputTokens: ceiling,
      settle: (usedTokens, recorded) => {
        if (settled) {
          return;
        }
        settled = true;
        if (run !== undefined) {
          run.heldTokens -= held;
          run.spentTokens += usedTokens;
        }
        const free = (): void => this.freeLabTokens(userId, held);
        void Promise.resolve(recorded).then(free, free);
      },
    };
  }

  // Throws the quota refusal chat throws; null when no window limits the user.
  private labQuotaCeiling(
    entitlements: UserEntitlements | null,
    userId: string,
    promptTokens: number,
  ): number | null {
    if (entitlements === null) {
      return null;
    }
    this.assertQuotaRemaining(entitlements, userId, promptTokens);
    return resolveQuotaHeadroom(entitlements.quota, promptTokens).maxOutputTokens;
  }

  /**
   * The most input tokens the plan accepts in one agent call, or null for no
   * limit: an administrator, a free local provider, or a server that reports
   * none. A failed read is also null, because auth still enforces the limit.
   */
  async agentInputTokenLimit(userId: string, provider: string): Promise<number | null> {
    if (isPaygExemptProvider(provider)) return null;
    try {
      const entitlements = await this.resolve(userId);
      const limits: PlanCallInputLimits | undefined = entitlements.plan?.limits;
      const limit = limits?.maxInputTokensPerCall ?? 0;
      return entitlements.isAdmin || limit <= 0 ? null : limit;
    } catch {
      return null;
    }
  }

  // The output tokens this run may still ask for; unlimited outside a run.
  private labRunRoom(run: LabRunState | undefined, userId: string, promptTokens: number): number {
    if (run === undefined) {
      return Number.MAX_SAFE_INTEGER;
    }
    const room = LAB_RUN_MAX_TOKENS - run.spentTokens - run.heldTokens - promptTokens;
    if (run.calls < LAB_RUN_MAX_MODEL_CALLS && room >= MIN_USEFUL_OUTPUT_TOKENS) {
      return room;
    }
    this.logger.warn(
      `lab run ceiling reached user=${userId} calls=${String(run.calls)} spent=${String(run.spentTokens)} held=${String(run.heldTokens)}`,
    );
    throw new BusinessException(
      LAB_RUN_BUDGET_EXHAUSTED_MESSAGE,
      LAB_RUN_BUDGET_EXHAUSTED_CODE,
      HttpStatus.TOO_MANY_REQUESTS,
    );
  }

  private freeLabTokens(userId: string, held: number): void {
    const left = (this.labTokensInFlight.get(userId) ?? 0) - held;
    if (left > 0) {
      this.labTokensInFlight.set(userId, left);
    } else {
      this.labTokensInFlight.delete(userId);
    }
  }

  private highlightPickRefusal(
    code: string,
    userId: string,
    provider: string,
    model: string,
    status: HttpStatus = HttpStatus.FORBIDDEN,
  ): BusinessException {
    this.logger.warn(`highlight pick refused user=${userId} ${provider}/${model} code=${code}`);
    return new BusinessException('The selected model cannot be used here', code, status);
  }

  /**
   * The hard output ceiling this user's remaining allowance permits.
   *
   * Null means no ceiling — unlimited, admin, or no plan resolved. Otherwise
   * the reply physically cannot spend more than the user has left, which is
   * what turns the daily limit from an after-the-fact accounting note into an
   * actual limit: the gate refuses a request that cannot afford its prompt,
   * and this stops an admitted one from overrunning on the way out.
   *
   * Fails OPEN on a resolve error, exactly as the gate does. A quota lookup
   * that cannot answer must not silence a user's conversation.
   *
   * A window that ran out after the entry gate passed (sends made at the same
   * moment) throws the quota refusal: a ceiling of zero reaches the provider as
   * `max_tokens: 0`, which every provider rejects as a bad request.
   */
  async resolveOutputCeiling(userId: string, promptTokens: number): Promise<number | null> {
    let ent: UserEntitlements;
    try {
      ent = await this.resolve(userId);
    } catch {
      return null;
    }
    this.assertQuotaRemaining(ent, userId, promptTokens);
    return resolveQuotaHeadroom(ent.quota, promptTokens).maxOutputTokens;
  }

  // Asserts the user's plan unlocks the given feature. ADMIN bypasses via
  // hasPlanFeature. Throws a structured 403 BusinessException with code
  // PLAN_FEATURE_DISABLED and the feature name in the payload so the FE can
  // surface a precise error.
  assertPlanFeature(ent: UserEntitlements, feature: PlanFeature): void {
    this.assertFeatureEnabled(ent, feature, ent.userId);
  }

  // Defense-in-depth gate fired from inside the judge-referee manager right
  // before the critic LLM is invoked. The service-boundary gate
  // (assertCompareAccess) already checks `allowCriticReview` — this second
  // check ensures a future code path that bypasses the boundary (e.g. an
  // internal helper, a re-run, a regression) still cannot run the critic
  // without the plan unlock. Fails CLOSED: resolve() raises a 503 when entitlements cannot be reached,
  // and an unresolvable entitlement must not quietly unlock a paid feature.
  async assertCanUseCritic(userId: string): Promise<void> {
    const ent = await this.resolve(userId);
    this.assertFeatureEnabled(ent, 'allowCriticReview', userId);
  }

  /**
   * "Read aloud" gate (multimodal batch 9, ADR-122): 403 PLAN_FEATURE_DISABLED
   * when the plan has no text-to-speech. Called BEFORE anything paid — no
   * hold, no provider call. Fails CLOSED: resolve() raises the 503 every plan
   * gate raises when entitlements cannot be read.
   */
  async assertTextToSpeechAccess(userId: string): Promise<void> {
    const ent = await this.resolve(userId);
    this.assertFeatureEnabled(ent, 'allowTextToSpeech', userId);
  }

  // Centralized research-mode gate used by every chat entry point that exposes
  // the `researchMode` DTO field (normal chat + the 9 orchestration modes).
  // Combines the plan-level `allowResearchMode` unlock with the RESEARCH_USE
  // RBAC permission so a USER without RESEARCH_USE or on a plan that does not
  // unlock research gets a 403 before any enricher / research-service hop runs.
  // Fails CLOSED: resolve() raises a 503 when entitlements cannot be reached,
  // and an unresolvable entitlement must not quietly unlock a paid feature.
  async assertResearchAccess(userId: string): Promise<void> {
    const ent = await this.resolve(userId);
    this.assertFeatureEnabled(ent, 'allowResearchMode', userId);
    this.assertPermissionGranted(ent, Permission.RESEARCH_USE, userId);
  }

  /**
   * The same check as assertResearchAccess, as a question instead of a demand.
   *
   * AUTO means "decide for me", which is what the composer now sends on every
   * message. Treating that as a research REQUEST made assertResearchAccess
   * reject every free-plan message with PLAN_FEATURE_DISABLED — the user could
   * not chat at all. AUTO asks this instead and simply stays off the web when
   * the answer is no. Fails closed: any error means no research.
   */
  async hasResearchAccess(userId: string): Promise<boolean> {
    try {
      await this.assertResearchAccess(userId);
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Whether the user's plan unlocks `feature`, as a question (ADR-122).
   *
   * For gates that sit LOW in a turn — the media work a message happens to
   * need — where the caller answers "no" with a notice or a degraded path
   * rather than a 403 on the whole turn. ADMIN passes via hasPlanFeature.
   *
   * Fails CLOSED: when entitlements cannot be read this throws the same 503
   * every plan gate does. A caller that must never break the turn (helper
   * vision) catches it and takes the free path; one that is about to start
   * paid work (image generation) lets it surface as the outage it is.
   */
  async hasPlanFeatureFor(userId: string, feature: PlanFeature): Promise<boolean> {
    const ent = await this.resolve(userId);
    return hasPlanFeature(ent, feature);
  }

  /**
   * The longest video the user's plan processes, in seconds (ADR-122):
   * `null` unlimited (admin included), `0` disabled. Throws the same 503 as
   * every plan gate when entitlements cannot be read — the caller (native
   * video delivery) fails closed on it.
   */
  async maxVideoSecondsFor(userId: string): Promise<number | null> {
    const ent = await this.resolve(userId);
    return resolvePlanLimit(ent, (limits) => limits.maxVideoSeconds);
  }

  private assertFeaturesEnabled(
    ent: UserEntitlements,
    features: PlanFeature | readonly PlanFeature[],
    userId: string,
  ): void {
    const list: readonly PlanFeature[] = Array.isArray(features)
      ? (features as readonly PlanFeature[])
      : [features as PlanFeature];
    for (const feature of list) {
      this.assertFeatureEnabled(ent, feature, userId);
    }
  }

  // Records actual token usage to the durable ledger after a completed message.
  // Fail-soft: a recording error must never break the user's response.
  async recordUsage(params: {
    userId: string;
    planId: string | null;
    inputTokens: number;
    outputTokens: number;
    cachedTokens?: number;
    cacheWriteTokens?: number;
    reasoningTokens?: number;
    provider: string;
    model: string;
    /** Credit holds that already recorded this call; auth then writes no second usage row. */
    settledReservationIds?: readonly string[];
    /** Names the call when it belongs to a file try (ADR-319), so the tokens it counted can be given back. */
    chargeId?: string | undefined;
  }): Promise<void> {
    // Counted on the quota by an earlier run of this turn (ADR-286).
    const claim = claimTurnCharge(TurnChargeKind.USAGE);
    if (claim !== null && !(await claim)) {
      return;
    }
    const clientKind = currentClientKind();
    try {
      await this.adapter.finalizeQuota({
        ...(clientKind === undefined ? {} : { clientKind }),
        userId: params.userId,
        planId: params.planId,
        estimatedTokens: 0,
        inputTokens: params.inputTokens,
        outputTokens: params.outputTokens,
        ...tokenDetails(params),
        provider: params.provider,
        model: params.model,
        ...(params.settledReservationIds === undefined || params.settledReservationIds.length === 0
          ? {}
          : { settledReservationIds: [...params.settledReservationIds] }),
        ...(params.chargeId === undefined ? {} : { chargeId: params.chargeId }),
      });
    } catch (error) {
      this.logger.warn(
        `recordUsage: failed for user=${params.userId} — ${(error as Error).message}`,
      );
    }
  }

  /**
   * Records thinking the provider billed the platform and left out of the reported completion
   * (ADR-267). A record only: no hold, no quota, no token counter, no price to anyone. Never throws.
   */
  async recordUnbilledThinking(call: UnbilledThinkingCall): Promise<void> {
    await this.unbilledThinking.record(call);
  }

  /**
   * Holds one run of a metered feature before the work (F3d, ADR-110).
   * A plan limit is a business rule, not a security boundary: if auth-service
   * cannot be reached the run is allowed, and nothing is settled for it.
   */
  async reserveFeature(
    userId: string,
    feature: ReservedFeature,
    requestId: string,
    leaseOwner?: string,
  ): Promise<FeatureReservation> {
    try {
      return await this.adapter.reserveFeatureUsage({
        userId,
        feature,
        requestId,
        ...(leaseOwner === undefined ? {} : { leaseOwner }),
      });
    } catch (error) {
      this.logger.warn(
        `reserveFeature: feature=${feature} request=${requestId} unreachable, allowing - ${(error as Error).message}`,
      );
      return { allowed: true, reservationId: null };
    }
  }

  /** Says the run is alive until the returned function is called, so a repeat never runs beside it. */
  keepFeatureLease(
    reservationId: string | null,
    leaseOwner: string,
    leaseSeconds: number | null | undefined,
  ): () => void {
    return keepFeatureLease({ adapter: this.adapter, reservationId, leaseOwner, leaseSeconds });
  }

  /** Counts a delivered run or gives back a failed one; best effort. */
  async settleFeature(
    reservationId: string | null,
    outcome: FeatureSettlementOutcome,
    details?: FeatureSettlementDetails,
  ): Promise<void> {
    if (reservationId === null) {
      return;
    }
    try {
      await (details === undefined
        ? this.adapter.settleFeatureUsage(reservationId, outcome)
        : this.adapter.settleFeatureUsage(reservationId, outcome, details));
    } catch (error) {
      this.logger.warn(
        `settleFeature: reservation=${reservationId} outcome=${outcome} failed - ${(error as Error).message}`,
      );
    }
  }

  /**
   * The refund of the model tokens of a file turn that failed through our fault (ADR-319), asked for now so the
   * reply can say it. Never throws and never promises: any failure is `PENDING`, and auth-service finishes the
   * refund on its own.
   */
  async refundFileTry(userId: string, turn: FileTryTurn): Promise<FileTryRefund> {
    try {
      return await this.adapter.refundFileTry({ userId, ...turn });
    } catch (error) {
      this.logger.warn(
        `refundFileTry: user=${userId} turn=${turn.userMessageId} not answered, the background job finishes it - ${(error as Error).message}`,
      );
      return { state: 'PENDING' };
    }
  }

  async recordFeatureUsage(
    userId: string,
    feature: ResearchUsageFeature,
    requestId: string,
  ): Promise<void> {
    try {
      await this.adapter.recordFeatureUsage({ userId, feature, requestId });
    } catch (error) {
      this.logger.warn(
        `recordFeatureUsage: feature=${feature} request=${requestId} failed - ${(error as Error).message}`,
      );
    }
  }

  private assertFeatureEnabled(ent: UserEntitlements, feature: PlanFeature, userId: string): void {
    if (hasPlanFeature(ent, feature)) {
      return;
    }
    this.logger.warn(`assertFeatureEnabled: plan feature locked user=${userId} feature=${feature}`);
    throw new BusinessException(
      'Feature not available on your plan',
      'PLAN_FEATURE_DISABLED',
      HttpStatus.FORBIDDEN,
    );
  }

  // RBAC permission gate, parallels the contract emitted by shared-
  // entitlements' PermissionGuard (errorCode INSUFFICIENT_PERMISSIONS) so the
  // FE renders the same 403 it would have rendered for a guarded route. ADMIN
  // bypasses via hasPermission. Used by callers that need an in-service
  // permission check (e.g. compare-mode research enricher) and cannot decorate
  // the controller with @RequirePermissions because the gate is conditional.
  private assertPermissionGranted(
    ent: UserEntitlements,
    permission: Permission,
    userId: string,
  ): void {
    if (hasPermission(ent, permission)) {
      return;
    }
    this.logger.warn(
      `assertPermissionGranted: permission denied user=${userId} permission=${permission}`,
    );
    throw new BusinessException(
      'You do not have permission to perform this action',
      'INSUFFICIENT_PERMISSIONS',
      HttpStatus.FORBIDDEN,
    );
  }

  // The one plan decision for choosing a model as the primary, shared by the send gate and the
  // picker's availability list so the two can never disagree.
  //
  // The cost class must reach the helper: on a cost-class plan it answers "no" when none is
  // given, which refused every explicit model pick on every such plan (Auto passed it).
  private isPrimaryModelAllowed(
    ent: UserEntitlements,
    provider: string,
    model: string,
    costClass: ModelCostClass | null | undefined,
    credit: BoughtCreditOptions,
  ): boolean {
    const hasAllowedCostClass =
      ent.modelAccessMode !== PlanModelAccessMode.ALLOW_COST_CLASSES ||
      (!isMediaPickLocked(ent, provider) &&
        isCostClassOpen(ent, provider, model, costClass, credit));
    return (
      hasAllowedCostClass &&
      // The plan may name a picture model under its connector or its adapter: a no under any name wins.
      !isModelRefusedByPlanRow(ent, mediaProviderAliases(provider), model) &&
      isModelAllowedForUsage(
        ent,
        provider,
        model,
        ModelUsageType.PRIMARY,
        costClass ?? undefined,
        credit,
      )
    );
  }

  /**
   * Which of these models the user may pick, for the model picker to dim the rest.
   *
   * Answers from the same decision as the send gate. A model whose class cannot be
   * resolved counts as not allowed, exactly as it would when sent.
   */
  async listModelAccess(
    userId: string,
    models: ReadonlyArray<{ provider: string; model: string }>,
  ): Promise<ModelAccessEntry[]> {
    const ent = await this.resolve(userId);
    // A local pick is priced (and classed) under its catalog name, exactly as the send gate asks it.
    const priced = models.map(({ provider, model }) => ({
      provider: priceProviderOf(provider),
      model,
    }));
    const notInstalled = await this.notInstalledLocalPicks(models);
    // Always asked: the picker shows the cost band on every plan. One cached, batched call that
    // never throws; an unanswered model simply carries no band.
    const asked = [...priced, ...ollamaCloudPricePairs(models)];
    const bands = new Map<string, ModelCostClass | null>();
    const classes = await this.exposure.getCostClasses(asked, bands).catch(() => {
      this.logger.warn('listModelAccess: cost classes unavailable, entries carry no band');
      return new Map<string, ModelCostClass | null>();
    });
    // Only a plan with a price limit (Free, ADR-162) needs the second question; never throws.
    const priceCap = ent.freeCreditMaxModelOutputMicroUsd;
    const aboveCap =
      typeof priceCap === 'number'
        ? await this.exposure.getModelsAboveFreeCap(priced, priceCap).catch(() => {
            this.logger.warn('listModelAccess: price limit unavailable, no model marked dear');
            return new Set<string>();
          })
        : new Set<string>();
    return models.map(({ provider, model }) => {
      const key = costClassKey(priceProviderOf(provider), model);
      const costClass = classes.get(key);
      // A local model the runtime does not have would be refused on send, whatever the plan says.
      const allowed =
        !notInstalled.has(costClassKey(provider, model)) &&
        this.isPrimaryModelAllowed(ent, provider, model, costClass, { honourBoughtCredit: true });
      const shown = shownCostClass(provider, model, costClass, classes, bands);
      return {
        provider,
        model,
        allowed,
        ...(isModelHiddenByPlan(ent, provider, model) ? { hidden: true } : {}),
        ...(shown ? { costClass: shown } : {}),
        // Allowed on the plan (or admin) means included, so no credit is spent; a refused model
        // is never "covered". On a plan with a price limit (ADR-162) a model above it is allowed
        // but not covered: its request would draw credit instead of the free allowance. The same goes for a
        // model only the user's bought credit opens (ADR-350).
        coveredByAllowance:
          allowed && !aboveCap.has(key) && !isModelUnlockedByCredit(ent, provider, model),
      };
    });
  }

  private async notInstalledLocalPicks(
    models: ReadonlyArray<{ provider: string; model: string }>,
  ): Promise<Set<string>> {
    const missing = new Set<string>();
    for (const { provider, model } of models) {
      if (isLocalRuntimeProvider(provider) && !(await this.exposure.isExposed(provider, model))) {
        missing.add(costClassKey(provider, model));
      }
    }
    return missing;
  }

  private async isModelOnPlan(
    ent: UserEntitlements,
    provider: string,
    model: string,
    costProvider: string,
    credit: BoughtCreditOptions,
  ): Promise<boolean> {
    const costClass =
      ent.modelAccessMode === PlanModelAccessMode.ALLOW_COST_CLASSES
        ? await this.exposure.getCostClass(costProvider, model)
        : undefined;
    return this.isPrimaryModelAllowed(ent, provider, model, costClass, credit);
  }

  private async assertModelAllowed(
    ent: UserEntitlements,
    provider: string,
    model: string,
    userId: string,
    costProvider: string = priceProviderOf(provider),
    credit: BoughtCreditOptions = { honourBoughtCredit: true },
  ): Promise<void> {
    if (await this.isModelOnPlan(ent, provider, model, costProvider, credit)) {
      return;
    }
    this.logger.warn(`assertCanSendMessage: forbidden model user=${userId} ${provider}/${model}`);
    throw new BusinessException(
      'The selected model is not available on your plan',
      'MODEL_NOT_ALLOWED_FOR_PLAN',
      HttpStatus.FORBIDDEN,
    );
  }

  // The plan check answers "is this model on the user's plan". It cannot answer
  // "does ClawAI still offer this model at all", because plan rows are plain
  // strings and an administrator can unexpose a deployment long after a plan was
  // configured. Without this, a crafted request naming an unexposed model still
  // reached the provider.
  private async assertModelExposed(provider: string, model: string, userId: string): Promise<void> {
    // Generation providers are not in the exposure registry and never can be.
    //
    // `IMAGE_*` and the file-generation provider are not connector models with
    // deployment rows; they are capabilities that resolve their own credentials
    // downstream — image-service reads the OpenAI or Gemini connector config at
    // call time and fails with a specific error when it is missing. Asking the
    // registry whether `IMAGE_GEMINI/gemini-2.5-flash-image` is an exposed
    // deployment always answered no, so picking any image model in the composer
    // returned "The selected model is not available" no matter how the
    // connectors were configured.
    if (isGenerationProvider(provider)) {
      return;
    }

    if (await this.exposure.isExposed(provider, model)) {
      return;
    }
    this.logger.warn(`assertCanSendMessage: unexposed model user=${userId} ${provider}/${model}`);
    throw new BusinessException(
      'The selected model is not available',
      'MODEL_NOT_EXPOSED',
      HttpStatus.FORBIDDEN,
    );
  }

  /**
   * Refuses when the allowance cannot cover this request.
   *
   * `promptTokens` is counted by the caller BEFORE the provider is called. The
   * old check admitted anything while `remaining > 0` and reserved nothing, so
   * a user one token from their limit could still send a request whose reply
   * cost 1,600 — the overrun was the whole cost of the last answer. The prompt
   * is the half that can be known exactly, so it is charged against the
   * allowance up front, and what survives becomes the output ceiling.
   */
  private assertQuotaRemaining(ent: UserEntitlements, userId: string, promptTokens = 0): void {
    const headroom = resolveQuotaHeadroom(ent.quota, promptTokens);
    if (headroom.allowed) {
      return;
    }
    if (headroom.providerCostReached === true) {
      this.logger.warn(`assertQuotaRemaining: plan usage limit reached user=${userId}`);
      throw new BusinessException(
        PROVIDER_COST_ERROR_MESSAGE,
        PROVIDER_COST_ERROR_CODE,
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    const window = headroom.window ?? QuotaWindow.DAY;
    this.logger.warn(`assertCanSendMessage: quota exceeded user=${userId} window=${window}`);
    // The code has to be the stable machine value the frontend maps, not a
    // message key. It read 'quota.dailyLimitExceeded' here while the frontend
    // mapped QUOTA_DAILY_EXCEEDED, so nothing matched and the user got this
    // sentence in English regardless of their locale.
    const message = recordGet(QUOTA_WINDOW_MESSAGE, window);
    const errorCode = recordGet(QUOTA_WINDOW_ERROR_CODE, window);
    if (message === undefined || errorCode === undefined) {
      throw new Error(`No quota error mapping for window ${window}`);
    }
    throw new BusinessException(message, errorCode, HttpStatus.TOO_MANY_REQUESTS);
  }

  /**
   * Whether the token windows still fit one more model call with this prompt, asked before an extra call a model
   * caused (a follow-up search, ADR-244). Fails closed: an unreadable allowance means no extra call.
   */
  async hasTokenQuotaRoom(userId: string, promptTokens: number): Promise<boolean> {
    try {
      this.assertQuotaRemaining(await this.resolve(userId), userId, promptTokens);
      return true;
    } catch {
      return false;
    }
  }

  /**
   * What the user can still spend of the tightest token window (day, week or month), or null when no window
   * limits them. Asked before a Deep research job starts, so a report that cannot be paid for is refused before
   * anything is spent. Throws what every plan gate throws when entitlements cannot be read, and the plan usage
   * limit refusal when the month's provider cost limit is reached: a token figure of 0 would name the wrong limit.
   */
  async remainingTokensFor(userId: string): Promise<number | null> {
    const entitlements = await this.resolve(userId);
    if (entitlements.quota.boughtCreditContinues === true) {
      return null;
    }
    const headroom = resolveQuotaHeadroom(entitlements.quota, 0);
    if (headroom.providerCostReached === true) {
      this.assertQuotaRemaining(entitlements, userId);
    }
    return headroom.maxOutputTokens === null ? null : (headroom.remaining ?? 0);
  }

  /**
   * The Deep research job size of the user's plan, which sets how long its report is (plan A8). An older auth-service,
   * a plan without the field and an administrator read as STANDARD; it never throws, because a size only picks a length.
   */
  async deepResearchSizeFor(userId: string): Promise<DeepResearchJobSize> {
    try {
      return (
        (await this.resolve(userId)).plan?.limits.deepResearchJobSize ??
        DeepResearchJobSize.STANDARD
      );
    } catch {
      return DeepResearchJobSize.STANDARD;
    }
  }

  /** The user's choice for a used-up credit model (ADR-161). Absent reads as FALLBACK. */
  async creditFallbackModeFor(userId: string): Promise<UserEntitlements['creditFallbackMode']> {
    return (await this.resolve(userId)).creditFallbackMode;
  }

  /**
   * What the AUTO credit guard reads (ADR-161 amendment 2026-12-12): the user's setting and the
   * two wallet figures, from one entitlements read. Throws when entitlements are unreadable; the
   * caller treats that as "no guard", so the guard can only ever narrow a turn, never break it.
   */
  async creditGuardFactsFor(userId: string): Promise<CreditGuardFacts> {
    const entitlements = await this.resolve(userId);
    return {
      mode: toCreditGuardMode(entitlements.creditFallbackMode),
      wallet: entitlements.paygWallet ?? null,
    };
  }

  /**
   * An ended trial inside a turn bought credit pays: asked again on every read, so it stops once the credit is
   * spent. Null when the turn may not use credit or auth refuses that too (no credit, or charging off).
   */
  private async resolveOnBoughtCredit(
    userId: string,
    refusal: unknown,
  ): Promise<UserEntitlements | null> {
    const turn = currentCreditTurn();
    if (
      turn === undefined ||
      !(refusal instanceof EntitlementsRequestError) ||
      refusal.errorCode !== 'PLAN_TRIAL_EXPIRED'
    ) {
      return null;
    }
    try {
      const entitlements = await this.adapter.getEntitlements(userId, { creditPays: true });
      turn.carried = true;
      return withPlanFeaturesOff(entitlements);
    } catch (error: unknown) {
      this.logger.warn(
        `resolveOnBoughtCredit: refused for user=${userId}: ${error instanceof Error ? error.message : 'unknown'}`,
      );
      return null;
    }
  }

  private async resolve(userId: string): Promise<UserEntitlements> {
    try {
      return await this.adapter.getEntitlements(userId);
    } catch (error: unknown) {
      const carried = await this.resolveOnBoughtCredit(userId, error);
      if (carried !== null) {
        return carried;
      }
      // Name the actual fault. "unavailable" alone cannot distinguish a
      // timeout from a refused connection from a 500 upstream, and those are
      // three different fixes.
      this.logger.error(
        `resolve: entitlements unavailable for user=${userId} — ${describeEntitlementsFailure(
          error,
          ENTITLEMENTS_TIMEOUT_MS,
        )}`,
      );
      throw toEntitlementsException(error);
    }
  }
}
