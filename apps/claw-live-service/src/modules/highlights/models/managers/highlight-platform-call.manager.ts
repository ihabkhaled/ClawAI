import { randomUUID } from 'node:crypto';

import { Inject, Injectable, Logger } from '@nestjs/common';
import { HighlightErrorCode, type HighlightPlatformModelRef } from '@claw/shared-types';
import { calculateCostMicroUsd } from '@claw/shared-utilities';

import { HighlightModelResultKind } from '../../contracts/enums/highlight-model-result-kind.enum';
import { HighlightPlatformChain } from '../../contracts/enums/highlight-platform-chain.enum';
import type {
  HighlightModelResult,
  HighlightPlatformModelRequest,
} from '../../contracts/types/highlight-model.types';
import { HIGHLIGHT_PLATFORM_UNKNOWN_COST_MICRO_USD } from '../constants/highlight-models.constants';
import { HighlightPlatformModelClient } from '../clients/highlight-platform-model.client';
import { HighlightChatOutcomeKind } from '../enums/highlight-chat-outcome-kind.enum';
import { HighlightModelCallRepository } from '../repositories/highlight-model-call.repository';
import type {
  HighlightPlatformOutcome,
  HighlightProviderAnswer,
} from '../types/highlight-models.types';
import {
  highlightInvalidReply,
  highlightTransient,
} from '../utilities/highlight-call-failure.utility';
import { parseHighlightReply } from '../utilities/highlight-model-reply.utility';
import { assertHighlightModelRequest } from '../utilities/highlight-model-request.utility';
import { highlightUtcDayStart } from '../utilities/highlight-utc-day.utility';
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
    @Inject(HIGHLIGHT_CALL_PRICING_PORT) private readonly pricing: HighlightCallPricingPort,
  ) {}

  async invoke<TReply>(
    request: HighlightPlatformModelRequest<TReply>,
  ): Promise<HighlightModelResult<TReply>> {
    assertHighlightModelRequest(request);
    if (await this.budgetSpent(request.policy.platformDailyBudgetMicroUsd)) {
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

  private async budgetSpent(budgetMicroUsd: number): Promise<boolean> {
    const spent = await this.calls.platformSpendSince(highlightUtcDayStart(new Date()));
    const total =
      spent.knownMicroUsd + BigInt(spent.unknownCalls) * HIGHLIGHT_PLATFORM_UNKNOWN_COST_MICRO_USD;
    return total >= BigInt(budgetMicroUsd);
  }

  /** 0 for a call that was refused or never sent; null when the cost cannot be known. */
  private async cost(
    ref: HighlightPlatformModelRef,
    outcome: HighlightPlatformOutcome,
  ): Promise<bigint | null> {
    if (outcome.kind === HighlightChatOutcomeKind.OK) {
      return this.priced(ref, outcome.answer);
    }
    return outcome.kind === HighlightChatOutcomeKind.UNKNOWN ? null : 0n;
  }

  private async priced(
    ref: HighlightPlatformModelRef,
    answer: HighlightProviderAnswer,
  ): Promise<bigint | null> {
    if (answer.inputTokens === null || answer.outputTokens === null) return null;
    const rate = await this.pricing.rateFor(ref.connector, ref.model);
    if (!rate?.isPriced) return null;
    return BigInt(
      calculateCostMicroUsd(
        {
          inputTokens: answer.inputTokens,
          cachedInputTokens: 0,
          reasoningTokens: 0,
          outputTokens: answer.outputTokens,
          toolCalls: 0,
          searchCalls: 0,
          imageUnits: 0,
        },
        rate.rates,
      ),
    );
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
