import { randomUUID } from 'node:crypto';

import { Inject, Injectable, Logger } from '@nestjs/common';
import { HighlightErrorCode, type HighlightPlatformModelRef } from '@claw/shared-types';

import { HIGHLIGHT_MAX_UNIT_ATTEMPTS } from '../../contracts/constants/highlight-engine.constants';
import {
  HIGHLIGHT_MODEL_REPAIR_INSTRUCTION,
  HIGHLIGHT_MODEL_REPAIR_SUFFIX,
} from '../../contracts/constants/highlight-model-call.constants';
import {
  HIGHLIGHT_CALL_PRICING_PORT,
  HIGHLIGHT_POLICY_PORT,
} from '../../contracts/constants/highlight-tokens.constants';
import { HighlightModelResultKind } from '../../contracts/enums/highlight-model-result-kind.enum';
import type { HighlightCallPricingPort } from '../../contracts/ports/highlight-call-pricing.port';
import type { HighlightPolicyPort } from '../../contracts/ports/highlight-policy.port';
import type {
  HighlightModelFailure,
  HighlightModelResult,
  HighlightPickedModelRequest,
} from '../../contracts/types/highlight-model.types';
import type { HighlightModelRate } from '../../contracts/types/highlight-pricing.types';
import { highlightPlatformStyle } from '../../contracts/utilities/highlight-platform-paid.utility';
import { HighlightPlatformModelClient } from '../clients/highlight-platform-model.client';
import { HIGHLIGHT_PLATFORM_PICK_KEY_PREFIX } from '../constants/highlight-models.constants';
import { HighlightChatOutcomeKind } from '../enums/highlight-chat-outcome-kind.enum';
import { HighlightModelCallRepository } from '../repositories/highlight-model-call.repository';
import { HighlightPlatformBudgetService } from '../services/highlight-platform-budget.service';
import type {
  HighlightPlatformOutcome,
  HighlightPlatformPickDial,
  HighlightProviderAnswer,
} from '../types/highlight-models.types';
import {
  highlightInvalidReply,
  highlightPlatformPickFailure,
  highlightRefused,
  highlightTransient,
} from '../utilities/highlight-call-failure.utility';
import {
  highlightStorableReply,
  parseHighlightReply,
} from '../utilities/highlight-model-reply.utility';
import { highlightProviderCostMicroUsd } from '../utilities/highlight-provider-cost.utility';
import { HighlightModelAdmissionManager } from './highlight-model-admission.manager';

/**
 * A pick the platform pays for (a Free job). It never goes to chat: no wallet is held, no token
 * quota is read or counted, and nothing is added to what the user spent. What bounds it: the pick
 * is checked again as the user's plan allows it now, the policy's platform daily budget, and at most
 * as many dials of one request id as the engine retries a unit. It never pauses a job: nothing here
 * is something the user could fix. Every dial writes a HighlightProviderCost row.
 */
@Injectable()
export class HighlightPlatformPickManager {
  private readonly logger = new Logger(HighlightPlatformPickManager.name);

  constructor(
    private readonly calls: HighlightModelCallRepository,
    private readonly client: HighlightPlatformModelClient,
    private readonly admission: HighlightModelAdmissionManager,
    private readonly budget: HighlightPlatformBudgetService,
    @Inject(HIGHLIGHT_CALL_PRICING_PORT) private readonly pricing: HighlightCallPricingPort,
    @Inject(HIGHLIGHT_POLICY_PORT) private readonly policy: HighlightPolicyPort,
  ) {}

  async invoke<TReply>(
    request: HighlightPickedModelRequest<TReply>,
  ): Promise<HighlightModelResult<TReply>> {
    const { config } = await this.policy.active();
    const style = highlightPlatformStyle(config, request.provider);
    if (style === null) return highlightRefused(HighlightErrorCode.HIGHLIGHT_MODEL_NOT_ALLOWED);
    const refusal = await this.pickRefusal(request);
    if (refusal !== null) return refusal;
    const rate = await this.pricing.rateFor(request.provider, request.model);
    if (rate === null) return highlightTransient();
    const dial: HighlightPlatformPickDial = {
      ref: { connector: request.provider, model: request.model, style },
      rate,
      budgetMicroUsd: config.platformDailyBudgetMicroUsd,
    };
    const first = await this.attempt(request, dial, request.requestId, request.prompt.user);
    return first.kind !== HighlightModelResultKind.INVALID_REPLY || request.signal.aborted
      ? first
      : this.attempt(
          request,
          dial,
          `${request.requestId}${HIGHLIGHT_MODEL_REPAIR_SUFFIX}`,
          `${request.prompt.user}\n\n${HIGHLIGHT_MODEL_REPAIR_INSTRUCTION}`,
        );
  }

  /** What chat checks on every call of a paid job: still offered, priced, on the plan, sees. */
  private async pickRefusal<TReply>(
    request: HighlightPickedModelRequest<TReply>,
  ): Promise<HighlightModelFailure | null> {
    try {
      const [view] = await this.admission.admit(request.userId, [
        { provider: request.provider, model: request.model },
      ]);
      if (view === undefined) return highlightTransient();
      if (view.refusal !== null) return highlightRefused(view.refusal);
      return request.images.length > 0 && !view.supportsVision
        ? highlightRefused(HighlightErrorCode.HIGHLIGHT_MODEL_NOT_VISION)
        : null;
    } catch {
      // A fact that cannot be read is never an allowed model.
      this.logger.warn(`platform pick not checked jobId=${request.jobId}`);
      return highlightTransient();
    }
  }

  private async attempt<TReply>(
    request: HighlightPickedModelRequest<TReply>,
    dial: HighlightPlatformPickDial,
    dialId: string,
    userPrompt: string,
  ): Promise<HighlightModelResult<TReply>> {
    const keyPrefix = `${HIGHLIGHT_PLATFORM_PICK_KEY_PREFIX}${dialId}#`;
    if ((await this.calls.countProviderCosts(keyPrefix)) >= HIGHLIGHT_MAX_UNIT_ATTEMPTS) {
      this.logger.warn(`platform pick dialled out jobId=${request.jobId}`);
      return highlightRefused(HighlightErrorCode.HIGHLIGHT_MODEL_UNAVAILABLE);
    }
    if (await this.budget.isSpent(dial.budgetMicroUsd)) {
      this.logger.error(`the platform daily budget is spent jobId=${request.jobId}`);
      return highlightTransient(HighlightErrorCode.HIGHLIGHT_CAPACITY);
    }
    const started = Date.now();
    const outcome = await this.client.complete(dial.ref, {
      ...request,
      prompt: { system: request.prompt.system, user: userPrompt },
    });
    if (outcome === null) return highlightTransient();
    const cost = this.cost(dial.rate, outcome);
    await this.record(request, dial.ref, outcome, {
      idempotencyKey: `${keyPrefix}${randomUUID()}`,
      costMicroUsd: cost,
      latencyMs: Date.now() - started,
    });
    return outcome.kind === HighlightChatOutcomeKind.OK
      ? this.accept(request, outcome.answer)
      : highlightPlatformPickFailure(outcome);
  }

  /** 0 for a call that was refused or never sent; null when the cost cannot be known. */
  private cost(rate: HighlightModelRate, outcome: HighlightPlatformOutcome): bigint | null {
    if (outcome.kind === HighlightChatOutcomeKind.OK) {
      return highlightProviderCostMicroUsd(rate, outcome.answer);
    }
    return outcome.kind === HighlightChatOutcomeKind.UNKNOWN ? null : 0n;
  }

  private async record<TReply>(
    request: HighlightPickedModelRequest<TReply>,
    ref: HighlightPlatformModelRef,
    outcome: HighlightPlatformOutcome,
    facts: { idempotencyKey: string; costMicroUsd: bigint | null; latencyMs: number },
  ): Promise<void> {
    const answered = outcome.kind === HighlightChatOutcomeKind.OK ? outcome.answer : null;
    await this.calls.recordProviderCost({
      ...facts,
      jobId: request.jobId,
      stage: request.stage,
      provider: ref.connector,
      model: ref.model,
      units: request.images.length,
      inputTokens: answered?.inputTokens ?? null,
      outputTokens: answered?.outputTokens ?? null,
      succeeded: answered !== null,
    });
  }

  /**
   * The record a replay reads. `costMicroUsd` is what the call cost the user: nothing. What the
   * platform paid stays in its own cost row and never travels to the caller.
   */
  private async accept<TReply>(
    request: HighlightPickedModelRequest<TReply>,
    answer: HighlightProviderAnswer,
  ): Promise<HighlightModelResult<TReply>> {
    const parsed = parseHighlightReply(answer.content, request.schema);
    if (!parsed.ok) return highlightInvalidReply();
    await this.calls.record({
      requestId: request.requestId,
      jobId: request.jobId,
      stage: request.stage,
      provider: request.provider,
      model: request.model,
      reply: highlightStorableReply(parsed.value),
      inputTokens: answer.inputTokens,
      outputTokens: answer.outputTokens,
      chargedMicroUsd: 0n,
      costDisclosed: true,
    });
    return {
      kind: HighlightModelResultKind.OK,
      value: parsed.value,
      provider: request.provider,
      model: request.model,
      inputTokens: answer.inputTokens,
      outputTokens: answer.outputTokens,
      costMicroUsd: 0n,
      chargedMicroUsd: 0n,
      replayed: false,
    };
  }
}
