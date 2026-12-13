import { randomUUID } from 'node:crypto';

import { Inject, Injectable, Logger } from '@nestjs/common';
import { HighlightErrorCode } from '@claw/shared-types';

import { HighlightModelResultKind } from '../../contracts/enums/highlight-model-result-kind.enum';
import { HighlightPlatformChain } from '../../contracts/enums/highlight-platform-chain.enum';
import type {
  HighlightModelResult,
  HighlightPlatformModelRequest,
} from '../../contracts/types/highlight-model.types';
import { HIGHLIGHT_ACCOUNT_REFUSED_STATUSES } from '../constants/highlight-models.constants';
import { HighlightPlatformModelClient } from '../clients/highlight-platform-model.client';
import { HighlightBudgetOutcome } from '../enums/highlight-budget-outcome.enum';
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
import { highlightPlatformReservationMicroUsd } from '../utilities/highlight-platform-reservation.utility';
import {
  highlightBilledOutputTokens,
  highlightProviderCostMicroUsd,
} from '../utilities/highlight-provider-cost.utility';
import type { HighlightModelRate } from '../../contracts/types/highlight-pricing.types';
import {
  HIGHLIGHT_CALL_PRICING_PORT,
  HIGHLIGHT_PLATFORM_CHARGE_PORT,
} from '../../contracts/constants/highlight-tokens.constants';
import type { HighlightCallPricingPort } from '../../contracts/ports/highlight-call-pricing.port';
import type { HighlightPlatformChargePort } from '../../contracts/ports/highlight-platform-charge.port';
import { HighlightChargeOutcomeKind } from '../../contracts/enums/highlight-charge-outcome-kind.enum';
import type { HighlightPlatformChargeCategory } from '../../contracts/enums/highlight-platform-charge-category.enum';
import { HighlightError } from '../../contracts/errors/highlight.error';
import { highlightPlatformChargeCategoryOf } from '../../contracts/utilities/highlight-platform-charge.utility';

/**
 * A platform-paid call walks one policy chain; the first valid reply wins (the next entry is the
 * repair). A connector that refuses the key or has no credit is not asked again in that walk. Every dialled call writes a HighlightProviderCost row: its maximum
 * is reserved against the job's daily cap (Free or not) before the dial, then replaced by what it
 * cost. A call of unknown cost counts at a fixed figure, never zero. Four steps of the 2026-12-13 quality
 * wave (clip research, caption correction, the OBSERVE sweep; the clip re-hear is the speech route's) are
 * also charged to the user at the winning call's real cost (ADR-303, `charged`); every other platform
 * call is the platform's.
 */
@Injectable()
export class HighlightPlatformCallManager {
  private readonly logger = new Logger(HighlightPlatformCallManager.name);

  constructor(
    private readonly calls: HighlightModelCallRepository,
    private readonly client: HighlightPlatformModelClient,
    private readonly budget: HighlightPlatformBudgetService,
    @Inject(HIGHLIGHT_CALL_PRICING_PORT) private readonly pricing: HighlightCallPricingPort,
    @Inject(HIGHLIGHT_PLATFORM_CHARGE_PORT) private readonly charges: HighlightPlatformChargePort,
  ) {}

  async invoke<TReply>(
    request: HighlightPlatformModelRequest<TReply>,
  ): Promise<HighlightModelResult<TReply>> {
    assertHighlightModelRequest(request);
    const category = highlightPlatformChargeCategoryOf(request);
    return category === null ? this.walk(request) : this.charged(request, category);
  }

  /**
   * One of the quality wave's steps (ADR-303): the user's wallet pays what the winning call really
   * cost, through the platform charge port, which reserves its largest charge against the approved
   * maximum before anything is dialled. A refusal (the approved maximum, an empty wallet) is a pause
   * the caller reads: an optional step is skipped. A price the meter cannot read is transient.
   */
  private async charged<TReply>(
    request: HighlightPlatformModelRequest<TReply>,
    category: HighlightPlatformChargeCategory,
  ): Promise<HighlightModelResult<TReply>> {
    if (request.signal.aborted) return highlightTransient();
    try {
      const outcome = await this.charges.run(
        {
          category,
          jobId: request.jobId,
          userId: request.userId,
          requestId: request.requestId,
          signal: request.signal,
        },
        async () => {
          const value = await this.walk(request);
          return {
            value,
            isUsable: value.kind === HighlightModelResultKind.OK,
            costMicroUsd: value.kind === HighlightModelResultKind.OK ? value.costMicroUsd : null,
          };
        },
      );
      return outcome.kind === HighlightChargeOutcomeKind.PAUSED
        ? { kind: HighlightModelResultKind.PAUSED, reason: outcome.reason }
        : outcome.value;
    } catch (error: unknown) {
      // A unit that was stopped while it waited for its hold: nothing was sent.
      if (request.signal.aborted) return highlightTransient();
      if (
        error instanceof HighlightError &&
        error.code === HighlightErrorCode.HIGHLIGHT_BILLING_UNAVAILABLE
      ) {
        return highlightTransient(HighlightErrorCode.HIGHLIGHT_BILLING_UNAVAILABLE);
      }
      throw error;
    }
  }

  /** The chain walk: every dialled call is booked as the platform's cost, whoever pays for the step. */
  private async walk<TReply>(
    request: HighlightPlatformModelRequest<TReply>,
  ): Promise<HighlightModelResult<TReply>> {
    const bucket = this.budget.bucketOf(await this.calls.jobPlanSlug(request.jobId));
    const chains = request.policy.platformModelChains;
    const chain = request.chain === HighlightPlatformChain.VISION ? chains.vision : chains.text;
    let invalid = false;
    const refused = new Set<string>();
    for (const ref of chain) {
      if (request.signal.aborted) break;
      if (refused.has(ref.connector)) continue;
      const rate = await this.pricing.rateFor(ref.connector, ref.model);
      // Every dialled call costs on its own, a retried unit included.
      const idempotencyKey = `${request.requestId}:${randomUUID()}`;
      const reserved = await this.budget.reserve({
        bucket,
        reservedMicroUsd: highlightPlatformReservationMicroUsd(this.pricing, rate, request, {
          provider: ref.connector,
          model: ref.model,
        }),
        row: {
          idempotencyKey,
          jobId: request.jobId,
          stage: request.stage,
          provider: ref.connector,
          model: ref.model,
          units: request.images.length,
        },
      });
      if (reserved !== HighlightBudgetOutcome.RESERVED) {
        this.logger.error(`the ${bucket} daily budget is spent jobId=${request.jobId}`);
        return highlightTransient(HighlightErrorCode.HIGHLIGHT_CAPACITY);
      }
      const started = Date.now();
      const outcome = await this.client.complete(ref, request);
      // Nothing was dialled: not counted against the day or the job's call ceiling.
      if (outcome === null || outcome.kind === HighlightChatOutcomeKind.NOT_SENT) {
        await this.budget.discard(idempotencyKey);
        continue;
      }
      const cost = this.cost(rate, outcome);
      await this.settle(idempotencyKey, outcome, cost, Date.now() - started);
      if (this.isAccountRefusal(outcome)) refused.add(ref.connector);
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
    if (invalid) return highlightInvalidReply();
    const isProviderRefused = chain.length > 0 && chain.every((ref) => refused.has(ref.connector));
    return isProviderRefused
      ? { ...highlightTransient(), isProviderRefused }
      : highlightTransient();
  }

  private isAccountRefusal(outcome: HighlightPlatformOutcome): boolean {
    return (
      outcome.kind === HighlightChatOutcomeKind.REJECTED &&
      HIGHLIGHT_ACCOUNT_REFUSED_STATUSES.includes(outcome.status)
    );
  }

  /** 0 for a call that was refused or never sent; null when the cost cannot be known. */
  private cost(rate: HighlightModelRate | null, outcome: HighlightPlatformOutcome): bigint | null {
    if (outcome.kind === HighlightChatOutcomeKind.OK) {
      return highlightProviderCostMicroUsd(rate, outcome.answer);
    }
    return outcome.kind === HighlightChatOutcomeKind.UNKNOWN ? null : 0n;
  }

  private settle(
    idempotencyKey: string,
    outcome: HighlightPlatformOutcome,
    costMicroUsd: bigint | null,
    latencyMs: number,
  ): Promise<void> {
    const answered = outcome.kind === HighlightChatOutcomeKind.OK ? outcome.answer : null;
    return this.budget.settle(idempotencyKey, {
      costMicroUsd,
      inputTokens: answered?.inputTokens ?? null,
      outputTokens: answered === null ? null : highlightBilledOutputTokens(answered),
      latencyMs,
      succeeded: answered !== null,
    });
  }
}
