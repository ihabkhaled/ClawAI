import { type Logger } from '@nestjs/common';
import { knownContextWindow } from '@claw/shared-utilities';
import {
  ProviderCreditExhaustedException,
  ProviderModelUnavailableException,
} from '../../../common/errors';
import type { LlmResponse } from '../types/execution.types';
import type { AssembledContext } from '../types/context.types';
import type { ContextAssemblyManager } from './context-assembly.manager';
import { computeWindowFitMaxTokens } from '../constants/output-token-bounds.constants';
import type { ExecutionOptions } from '../types/execution-options.types';
import { delay } from '../utilities/runtime-v2-provider-failure.utility';
import { isAccountExhaustion } from '../utilities/provider-http-failure.utility';
import type { ProviderRetryPlan } from '../types/provider-retry.types';
import { type ModelOutputLimitClient } from '../clients/model-output-limit.client';
import { type ModelUnavailableClient } from '../clients/model-unavailable.client';
import { ProviderCircuitBreakerManager } from './provider-circuit-breaker.manager';
import { isAbortedSignal } from '../utilities/media-metadata.utility';
import { type SamplingParameterSupportManager } from './sampling-parameter-support.manager';
import { PROVIDER_CREDIT_MIN_OUTPUT_TOKENS } from '../constants/provider-credit.constants';
import { retryPaygCall, withOutputCeiling } from '../utilities/payg-metering.utility';
import { ProviderCreditHeadroomClient } from '../clients/provider-credit-headroom.client';
import type { PaygCallOptions } from '../types/payg.types';
import type { EffortTarget, SentEffort } from '../types/turn-effort.types';
import { estimatePromptTokens } from '../utilities/prompt-estimate.utility';
import type { RequestedOutputCapResolver } from '../types/chat-execution-collaborators.types';
import { retryPlanFor, withoutRefused } from '../utilities/provider-retry.utility';
import {
  effortParameterName,
  isEffortRejection,
  sentEffortOf,
  withinTurnEffort,
} from '../utilities/turn-effort.utility';

/**
 * What keeps a provider call from being refused: the output cap clamps sent before it,
 * the one retry after a recoverable refusal, and the account-exhaustion breaker.
 */
export class ProviderRecoveryManager {
  // Key-credit pre-flight (OpenRouter 402). It makes no call for a provider without
  // credit endpoints.
  private readonly providerCreditHeadroom = new ProviderCreditHeadroomClient();

  // In-memory-only breaker for hand-built instances (specs); Nest injects the
  // Redis-shared one (ADR-125 addendum).
  private readonly providerBreaker: ProviderCircuitBreakerManager;

  constructor(
    private readonly logger: Logger,
    private readonly contextAssembly: ContextAssemblyManager,
    // The same instance the request bodies read, so a learned rejection is honoured.
    private readonly samplingSupport: SamplingParameterSupportManager,
    sharedProviderBreaker: ProviderCircuitBreakerManager | undefined,
    private readonly modelOutputLimits: ModelOutputLimitClient | undefined,
    private readonly modelUnavailable: ModelUnavailableClient | undefined,
    private readonly paygRequestedMaxOutputTokens: RequestedOutputCapResolver,
  ) {
    this.providerBreaker = sharedProviderBreaker ?? new ProviderCircuitBreakerManager();
  }

  /**
   * Runs one chokepoint attempt and, for the three recoverable refusals, exactly
   * one more (ADR-124, ADR-125):
   *  - credit ("can only afford N")      → retry at 90% of N;
   *  - output limit ("≤ `16384`")        → retry at the stated ceiling, and
   *                                         remember it for the model;
   *  - transient upstream rate limit     → wait briefly, retry once.
   *
   * A provider whose ACCOUNT is out of credit trips the circuit breaker; while
   * it is open the provider is refused here with no hold and no call, so AUTO
   * moves on at once (half-open probe after the window).
   *
   * The retry is a distinct paid call: its own hold under its own request id
   * (rule 37 §15); the failed attempt's hold was already released. No loop: the
   * retry's own failure is thrown as-is, with one exception. A refused effort
   * level is first lowered, and if the lower one is refused too the field is
   * dropped: three attempts at most, only the answered one is billed.
   */
  async withProviderRecovery(
    provider: string,
    model: string,
    executionOptions: ExecutionOptions | undefined,
    paygCall: PaygCallOptions | undefined,
    attempt: (
      options: ExecutionOptions | undefined,
      call: PaygCallOptions | undefined,
    ) => Promise<LlmResponse>,
    deadline?: AbortSignal,
  ): Promise<LlmResponse> {
    // Background work has no turn; without one, a refused effort level could not be told from another refusal.
    return withinTurnEffort(() =>
      this.recoverOnce(provider, model, executionOptions, paygCall, attempt, deadline),
    );
  }

  /** The levels left for a default call once those this model refused lately are taken out. A pick is never filtered. */
  withoutRefusedEfforts(target: EffortTarget, listed: readonly string[]): readonly string[] {
    return listed.filter(
      (value) =>
        !this.samplingSupport.rejects(
          `${target.provider}/${target.model}`,
          effortParameterName(value),
        ),
    );
  }

  private async recoverOnce(
    provider: string,
    model: string,
    executionOptions: ExecutionOptions | undefined,
    paygCall: PaygCallOptions | undefined,
    attempt: (
      options: ExecutionOptions | undefined,
      call: PaygCallOptions | undefined,
    ) => Promise<LlmResponse>,
    deadline: AbortSignal | undefined,
  ): Promise<LlmResponse> {
    if (!(await this.providerBreaker.allowsCall(provider))) {
      this.logger.warn(
        `withProviderRecovery: ${provider} skipped — its account is out of credit (breaker open)`,
      );
      throw new ProviderCreditExhaustedException(undefined, true);
    }
    try {
      return await this.trackBreaker(provider, await attempt(executionOptions, paygCall));
    } catch (error: unknown) {
      // We gave up, the provider did not answer: it says nothing about its account, and there is no retry.
      if (isAbortedSignal(deadline)) {
        throw error;
      }
      await this.providerBreaker.recordOutcome(provider, isAccountExhaustion(error));
      if (error instanceof ProviderModelUnavailableException) {
        await this.modelUnavailable?.record(provider, model);
      }
      const sentEffort = sentEffortOf(provider, model);
      const plan = retryPlanFor(error, executionOptions, sentEffort?.value);
      if (plan === undefined) {
        throw error;
      }
      if (plan.dropEffort === true) {
        this.rememberRefusedDefault(provider, model, sentEffort);
      }
      await this.prepareProviderRetry(provider, model, plan);
      const ceilinged =
        plan.ceiling === undefined
          ? executionOptions
          : withOutputCeiling(executionOptions, plan.ceiling);
      const retryOptions = withoutRefused(ceilinged, plan);
      const retryCall = retryPaygCall(paygCall);
      try {
        return await this.trackBreaker(provider, await attempt(retryOptions, retryCall));
      } catch (retryError: unknown) {
        await this.providerBreaker.recordOutcome(provider, isAccountExhaustion(retryError));
        const lowered = sentEffortOf(provider, model);
        if (
          plan.dropEffort !== true ||
          lowered === undefined ||
          isAbortedSignal(deadline) ||
          !isEffortRejection(retryError, lowered.value)
        ) {
          throw retryError;
        }
        this.rememberRefusedDefault(provider, model, lowered);
        const bare = withoutRefused(retryOptions, { reason: plan.reason, dropEffort: true });
        return this.trackBreaker(provider, await attempt(bare, retryPaygCall(retryCall)));
      }
    }
  }

  /** A level the platform chose by itself is not offered to this model again for a while; a pick always is. */
  private rememberRefusedDefault(
    provider: string,
    model: string,
    sent: SentEffort | undefined,
  ): void {
    if (sent?.byDefault === true) {
      this.samplingSupport.record(`${provider}/${model}`, effortParameterName(sent.value));
    }
  }

  private async trackBreaker(provider: string, response: LlmResponse): Promise<LlmResponse> {
    await this.providerBreaker.recordOutcome(provider, false);
    return response;
  }

  /**
   * Before the one retry: remembers a learned output ceiling or a rejected
   * sampling parameter (so the resent body, and every later one, leaves it
   * out), and waits out a rate limit.
   */
  private async prepareProviderRetry(
    provider: string,
    model: string,
    plan: ProviderRetryPlan,
  ): Promise<void> {
    this.logger.warn(
      `withProviderRecovery: ${provider}/${model} ${plan.reason} — retrying once${plan.ceiling === undefined ? '' : ` with an output cap of ${String(plan.ceiling)}`}`,
    );
    if (plan.learnedMaxOutputTokens !== undefined) {
      await this.modelOutputLimits?.record(provider, model, plan.learnedMaxOutputTokens);
    }
    if (plan.dropSamplingParameter !== undefined) {
      this.samplingSupport.record(model, plan.dropSamplingParameter);
    }
    if (plan.delayMs !== undefined) {
      await delay(plan.delayMs);
    }
  }

  /**
   * Pre-flight clamps, in order: the model's known output ceiling (catalog or
   * learned, ADR-125), then what the provider key can afford (ADR-124).
   */
  async applyProviderLimits(
    provider: string,
    model: string,
    context: AssembledContext,
    executionOptions: ExecutionOptions | undefined,
  ): Promise<ExecutionOptions | undefined> {
    const clamped = await this.applyModelOutputLimit(provider, model, context, executionOptions);
    const fitted = this.applyWindowFit(provider, model, context, clamped);
    return this.applyProviderCreditCap(provider, model, context, fitted);
  }

  /** Never asks for more output than the model's shared window leaves after the prompt. */
  private applyWindowFit(
    provider: string,
    model: string,
    context: AssembledContext,
    executionOptions: ExecutionOptions | undefined,
  ): ExecutionOptions | undefined {
    const requested = this.paygRequestedMaxOutputTokens(provider, context, executionOptions);
    const fit = computeWindowFitMaxTokens(
      knownContextWindow(provider, model),
      estimatePromptTokens(this.contextAssembly, context),
      requested,
    );
    if (fit === undefined) {
      return executionOptions;
    }
    this.logger.log(
      `applyWindowFit: ${provider}/${model} output cap ${String(requested)} -> ${String(fit)} (context window)`,
    );
    return withOutputCeiling(executionOptions, fit);
  }

  /** Never sends a model more `max_tokens` than it is known to accept. */
  private async applyModelOutputLimit(
    provider: string,
    model: string,
    context: AssembledContext,
    executionOptions: ExecutionOptions | undefined,
  ): Promise<ExecutionOptions | undefined> {
    const known = await this.modelOutputLimits?.find(provider, model);
    if (known === undefined) {
      return executionOptions;
    }
    const requested = this.paygRequestedMaxOutputTokens(provider, context, executionOptions);
    if (known >= requested) {
      return executionOptions;
    }
    this.logger.log(
      `applyModelOutputLimit: ${provider}/${model} output cap ${String(requested)} -> ${String(known)} (model ceiling)`,
    );
    return withOutputCeiling(executionOptions, known);
  }

  /**
   * Pre-flight: lowers the output cap to what the provider KEY can pay for
   * (OpenRouter pre-authorizes `max_tokens × price` and refuses with a 402).
   *
   * Runs before the PAYG hold so the user's reservation is sized to the cap
   * actually sent. The final ceiling is the smallest of every cap in the chain:
   * thread / fast-path / quota (`applyQuotaCeiling`), the hosted default, the
   * PAYG hold, and this. A key that cannot pay for a minimal answer is refused
   * here with PROVIDER_CREDIT_EXHAUSTED — no hold, no provider call — and the
   * fallback chain moves on (a 503, not the user's 402). An unknown balance or
   * price sends no cap; the reactive retry covers what this cannot see.
   */
  private async applyProviderCreditCap(
    provider: string,
    model: string,
    context: AssembledContext,
    executionOptions: ExecutionOptions | undefined,
  ): Promise<ExecutionOptions | undefined> {
    const affordable = await this.providerCreditHeadroom.affordableOutputTokens(
      provider,
      model,
      estimatePromptTokens(this.contextAssembly, context),
    );
    if (affordable === undefined) {
      return executionOptions;
    }
    if (affordable < PROVIDER_CREDIT_MIN_OUTPUT_TOKENS) {
      this.logger.warn(
        `applyProviderCreditCap: ${provider}/${model} key cannot pay for a minimal answer — refused before the call`,
      );
      throw new ProviderCreditExhaustedException(undefined);
    }
    const requested = this.paygRequestedMaxOutputTokens(provider, context, executionOptions);
    if (affordable >= requested) {
      return executionOptions;
    }
    this.logger.log(
      `applyProviderCreditCap: ${provider}/${model} output cap ${String(requested)} -> ${String(affordable)} to fit the provider key's credit`,
    );
    return withOutputCeiling(executionOptions, affordable);
  }
}
