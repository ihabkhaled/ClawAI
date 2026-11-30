import { Inject, Injectable, Logger } from '@nestjs/common';
import { HighlightErrorCode } from '@claw/shared-types';

import type { HighlightModelCall } from '../../../../generated/prisma';
import { HighlightError } from '../../contracts/errors/highlight.error';
import { HighlightModelResultKind } from '../../contracts/enums/highlight-model-result-kind.enum';
import { HighlightSpendOutcomeKind } from '../../contracts/enums/highlight-spend-outcome-kind.enum';
import type { HighlightSpendTicket } from '../../contracts/types/highlight-charge.types';
import type {
  HighlightModelResult,
  HighlightPickedModelRequest,
} from '../../contracts/types/highlight-model.types';
import { isHighlightPlatformPaidPlan } from '../../contracts/utilities/highlight-platform-paid.utility';
import { HighlightChatGenerateClient } from '../clients/highlight-chat-generate.client';
import { HighlightChatOutcomeKind } from '../enums/highlight-chat-outcome-kind.enum';
import { HighlightModelCallRepository } from '../repositories/highlight-model-call.repository';
import type { HighlightChatAnswer, HighlightChatOutcome } from '../types/highlight-models.types';
import {
  highlightInvalidReply,
  highlightPausedForCredit,
  highlightRefused,
  highlightRejectionResult,
  highlightTransient,
} from '../utilities/highlight-call-failure.utility';
import { HighlightPlatformPickManager } from './highlight-platform-pick.manager';
import {
  highlightStorableReply,
  parseHighlightReply,
} from '../utilities/highlight-model-reply.utility';
import { assertHighlightModelRequest } from '../utilities/highlight-model-request.utility';
import {
  HIGHLIGHT_MODEL_REPAIR_INSTRUCTION,
  HIGHLIGHT_MODEL_REPAIR_SUFFIX,
} from '../../contracts/constants/highlight-model-call.constants';
import {
  HIGHLIGHT_CALL_PRICING_PORT,
  HIGHLIGHT_MODEL_SPEND_PORT,
} from '../../contracts/constants/highlight-tokens.constants';
import type { HighlightCallPricingPort } from '../../contracts/ports/highlight-call-pricing.port';
import type { HighlightModelSpendPort } from '../../contracts/ports/highlight-model-spend.port';
import type { HighlightModelRate } from '../../contracts/types/highlight-pricing.types';

/**
 * One pick call, in the order of the port's contract: replay a stored record. A job the platform
 * pays for (Free) then goes to HighlightPlatformPickManager. Every other job is billed to the user:
 * reserve the call's maximum, call chat, validate, store the reply and the charged amount, settle.
 * An invalid reply is asked for once more, with its own reservation and its own chat request id.
 */
@Injectable()
export class HighlightPickedCallManager {
  private readonly logger = new Logger(HighlightPickedCallManager.name);

  constructor(
    private readonly calls: HighlightModelCallRepository,
    private readonly chat: HighlightChatGenerateClient,
    private readonly platformPicks: HighlightPlatformPickManager,
    @Inject(HIGHLIGHT_MODEL_SPEND_PORT) private readonly spend: HighlightModelSpendPort,
    @Inject(HIGHLIGHT_CALL_PRICING_PORT) private readonly pricing: HighlightCallPricingPort,
  ) {}

  async invoke<TReply>(
    request: HighlightPickedModelRequest<TReply>,
  ): Promise<HighlightModelResult<TReply>> {
    assertHighlightModelRequest(request);
    const stored = await this.calls.findByRequestId(request.requestId);
    if (stored !== null) return this.replay(request, stored);
    if (request.signal.aborted) return highlightTransient();
    if (isHighlightPlatformPaidPlan(await this.calls.jobPlanSlug(request.jobId))) {
      return this.platformPicks.invoke(request);
    }
    const rate = await this.pricing.rateFor(request.provider, request.model);
    if (rate === null) return highlightTransient();
    if (!rate.isPriced || rate.isFallbackRate) {
      return highlightRefused(HighlightErrorCode.HIGHLIGHT_MODEL_NOT_PRICED);
    }
    const first = await this.attempt(request, rate, request.requestId, request.prompt.user);
    return first.kind !== HighlightModelResultKind.INVALID_REPLY || request.signal.aborted
      ? first
      : this.attempt(
          request,
          rate,
          `${request.requestId}${HIGHLIGHT_MODEL_REPAIR_SUFFIX}`,
          `${request.prompt.user}\n\n${HIGHLIGHT_MODEL_REPAIR_INSTRUCTION}`,
        );
  }

  private async attempt<TReply>(
    request: HighlightPickedModelRequest<TReply>,
    rate: HighlightModelRate,
    chatRequestId: string,
    userPrompt: string,
  ): Promise<HighlightModelResult<TReply>> {
    const maximum = this.pricing.maxCallMicroUsd(rate, {
      // The separator chat puts between the two prompts when it sizes its hold.
      promptChars: request.prompt.system.length + userPrompt.length + 1,
      imageCount: request.images.length,
      maxOutputTokens: request.maxOutputTokens,
    });
    const reservation = await this.spend.reserveModelSpend(
      request.jobId,
      request.requestId,
      maximum,
    );
    if (reservation.kind === HighlightSpendOutcomeKind.PAUSED) {
      return { kind: HighlightModelResultKind.PAUSED, reason: reservation.reason };
    }
    let outcome: HighlightChatOutcome;
    try {
      outcome = await this.chat.generate(request, chatRequestId, userPrompt);
    } catch (error: unknown) {
      await this.spend.settleSpend(reservation.ticket, null);
      throw error;
    }
    if (outcome.kind === HighlightChatOutcomeKind.OK) {
      return this.accept(request, reservation.ticket, outcome.answer);
    }
    if (outcome.kind === HighlightChatOutcomeKind.UNKNOWN) {
      // A timeout may still have been paid for: it counts at the reserved maximum.
      await this.spend.settleSpend(reservation.ticket, null);
      return highlightTransient();
    }
    await this.spend.settleSpend(reservation.ticket, 0n);
    return outcome.kind === HighlightChatOutcomeKind.REJECTED
      ? highlightRejectionResult(outcome.status, outcome.code)
      : highlightTransient();
  }

  private async accept<TReply>(
    request: HighlightPickedModelRequest<TReply>,
    ticket: HighlightSpendTicket,
    answer: HighlightChatAnswer,
  ): Promise<HighlightModelResult<TReply>> {
    const parsed = parseHighlightReply(answer.content, request.schema);
    if (!parsed.ok) {
      await this.spend.settleSpend(ticket, answer.costMicroUsd);
      // A reply cut by the balance cannot be repaired by asking again.
      return answer.clamped ? highlightPausedForCredit() : highlightInvalidReply();
    }
    const charged = answer.costMicroUsd ?? ticket.reservedMicroUsd;
    let recorded: boolean;
    try {
      // One statement between the answer and the record: the only window a retry pays twice in.
      recorded = await this.calls.record({
        requestId: request.requestId,
        jobId: request.jobId,
        stage: request.stage,
        provider: request.provider,
        model: request.model,
        reply: highlightStorableReply(parsed.value),
        inputTokens: answer.inputTokens,
        outputTokens: answer.outputTokens,
        chargedMicroUsd: charged,
        costDisclosed: answer.costMicroUsd !== null,
      });
    } catch (error: unknown) {
      await this.spend.settleSpend(ticket, answer.costMicroUsd);
      throw error;
    }
    const counted = await this.spend.settleSpend(ticket, answer.costMicroUsd);
    if (!recorded) {
      this.logger.warn(`a record already exists requestId=${request.requestId}`);
      const first = await this.calls.findByRequestId(request.requestId);
      if (first !== null) return this.replay(request, first);
    }
    return {
      kind: HighlightModelResultKind.OK,
      value: parsed.value,
      provider: request.provider,
      model: request.model,
      inputTokens: answer.inputTokens,
      outputTokens: answer.outputTokens,
      costMicroUsd: answer.costMicroUsd,
      chargedMicroUsd: counted,
      replayed: false,
    };
  }

  /** The stored reply is validated again: a schema that changed refuses a stale record. */
  private replay<TReply>(
    request: HighlightPickedModelRequest<TReply>,
    stored: HighlightModelCall,
  ): HighlightModelResult<TReply> {
    if (
      stored.jobId !== request.jobId ||
      stored.provider !== request.provider ||
      stored.model !== request.model
    ) {
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_INVALID_STATE);
    }
    const parsed = request.schema.safeParse(stored.reply);
    if (!parsed.success) return highlightInvalidReply();
    return {
      kind: HighlightModelResultKind.OK,
      value: parsed.data,
      provider: stored.provider,
      model: stored.model,
      inputTokens: stored.inputTokens,
      outputTokens: stored.outputTokens,
      costMicroUsd: stored.costDisclosed ? stored.chargedMicroUsd : null,
      chargedMicroUsd: stored.chargedMicroUsd,
      replayed: true,
    };
  }
}
