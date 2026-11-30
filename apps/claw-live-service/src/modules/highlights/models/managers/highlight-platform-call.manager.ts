import { randomUUID } from 'node:crypto';

import { Inject, Injectable, Logger } from '@nestjs/common';
import { HighlightErrorCode, type HighlightPlatformModelRef } from '@claw/shared-types';

import { HighlightModelResultKind } from '../../contracts/enums/highlight-model-result-kind.enum';
import { HighlightPlatformChain } from '../../contracts/enums/highlight-platform-chain.enum';
import type {
  HighlightModelResult,
  HighlightPlatformModelRequest,
} from '../../contracts/types/highlight-model.types';
import { HighlightPlatformModelClient } from '../clients/highlight-platform-model.client';
import { HighlightChatOutcomeKind } from '../enums/highlight-chat-outcome-kind.enum';
import { HighlightModelCallRepository } from '../repositories/highlight-model-call.repository';
import { HighlightPlatformBudgetService } from '../services/highlight-platform-budget.service';
import type { HighlightPlatformOutcome } from '../types/highlight-models.types';
import {
  highlightInvalidReply,
  highlightTransient,
} from '../utilities/highlight-call-failure.utility';
import { parseHighlightReply } from '../utilities/highlight-model-reply.utility';
import { assertHighlightModelRequest } from '../utilities/highlight-model-request.utility';
import { highlightProviderCostMicroUsd } from '../utilities/highlight-provider-cost.utility';
import { HIGHLIGHT_CALL_PRICING_PORT } from '../../contracts/constants/highlight-tokens.constants';
import type { HighlightCallPricingPort } from '../../contracts/ports/highlight-call-pricing.port';

/**
 * A platform-paid call walks one policy chain; the first valid reply wins (the next entry is the
 * repair). Every dialled call writes a HighlightProviderCost row, never a user charge. The policy's
 * daily budget stops further calls; a call of unknown cost counts at a fixed figure, never zero.
 */
@Injectable()
export class HighlightPlatformCallManager {
  private readonly logger = new Logger(HighlightPlatformCallManager.name);

  constructor(
    private readonly calls: HighlightModelCallRepository,
    private readonly client: HighlightPlatformModelClient,
    private readonly budget: HighlightPlatformBudgetService,
    @Inject(HIGHLIGHT_CALL_PRICING_PORT) private readonly pricing: HighlightCallPricingPort,
  ) {}

  async invoke<TReply>(
    request: HighlightPlatformModelRequest<TReply>,
  ): Promise<HighlightModelResult<TReply>> {
    assertHighlightModelRequest(request);
    if (await this.budget.isSpent(request.policy.platformDailyBudgetMicroUsd)) {
      this.logger.error(`the platform daily budget is spent jobId=${request.jobId}`);
      return highlightTransient(HighlightErrorCode.HIGHLIGHT_CAPACITY);
    }
    const chains = request.policy.platformModelChains;
    const chain = request.chain === HighlightPlatformChain.VISION ? chains.vision : chains.text;
    let invalid = false;
    for (const ref of chain) {
      if (request.signal.aborted) break;
      const started = Date.now();
      const outcome = await this.client.complete(ref, request);
      if (outcome === null) continue;
      const cost = await this.cost(ref, outcome);
      await this.record(request, ref, outcome, cost, Date.now() - started);
      if (outcome.kind !== HighlightChatOutcomeKind.OK) continue;
      const parsed = parseHighlightReply(outcome.answer.content, request.schema);
      if (!parsed.ok) {
        invalid = true;
        continue;
      }
      return {
        kind: HighlightModelResultKind.OK,
        value: parsed.value,
        provider: ref.connector,
        model: ref.model,
        inputTokens: outcome.answer.inputTokens,
        outputTokens: outcome.answer.outputTokens,
        costMicroUsd: cost,
        chargedMicroUsd: 0n,
        replayed: false,
      };
    }
    return invalid ? highlightInvalidReply() : highlightTransient();
  }

  /** 0 for a call that was refused or never sent; null when the cost cannot be known. */
  private async cost(
    ref: HighlightPlatformModelRef,
    outcome: HighlightPlatformOutcome,
  ): Promise<bigint | null> {
    if (outcome.kind === HighlightChatOutcomeKind.OK) {
      const rate = await this.pricing.rateFor(ref.connector, ref.model);
      return highlightProviderCostMicroUsd(rate, outcome.answer);
    }
    return outcome.kind === HighlightChatOutcomeKind.UNKNOWN ? null : 0n;
  }

  private async record<TReply>(
    request: HighlightPlatformModelRequest<TReply>,
    ref: HighlightPlatformModelRef,
    outcome: HighlightPlatformOutcome,
    costMicroUsd: bigint | null,
    latencyMs: number,
  ): Promise<void> {
    const answered = outcome.kind === HighlightChatOutcomeKind.OK ? outcome.answer : null;
    await this.calls.recordProviderCost({
      // Every dialled call costs on its own, a retried unit included.
      idempotencyKey: `${request.requestId}:${randomUUID()}`,
      jobId: request.jobId,
      stage: request.stage,
      provider: ref.connector,
      model: ref.model,
      units: request.images.length,
      inputTokens: answered?.inputTokens ?? null,
      outputTokens: answered?.outputTokens ?? null,
      costMicroUsd,
      latencyMs,
      succeeded: answered !== null,
    });
  }
}
