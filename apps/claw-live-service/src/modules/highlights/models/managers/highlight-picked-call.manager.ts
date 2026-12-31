import { Inject, Injectable, Logger } from '@nestjs/common';
import { HighlightErrorCode } from '@claw/shared-types';

import type { HighlightModelCall } from '../../../../generated/prisma';
import { HighlightError } from '../../contracts/errors/highlight.error';
import { HighlightModelResultKind } from '../../contracts/enums/highlight-model-result-kind.enum';
import { HighlightSpendOutcomeKind } from '../../contracts/enums/highlight-spend-outcome-kind.enum';
import type {
  HighlightModelFailure,
  HighlightModelPaused,
  HighlightModelResult,
  HighlightPickedModelRequest,
} from '../../contracts/types/highlight-model.types';
import { highlightPickMaxOutputTokens } from '../../contracts/utilities/highlight-pick-output.utility';
import { isHighlightPlatformPaidPlan } from '../../contracts/utilities/highlight-platform-paid.utility';
import { HighlightChatGenerateClient } from '../clients/highlight-chat-generate.client';
import { HighlightChatOutcomeKind } from '../enums/highlight-chat-outcome-kind.enum';
import { HighlightModelCallRepository } from '../repositories/highlight-model-call.repository';
import { highlightPendingSettlementSchema } from '../schemas/highlight-model-service.schema';
import type {
  HighlightBilledDial,
  HighlightCallFailureOutcome,
  HighlightChatAnswer,
  HighlightChatOutcome,
  HighlightChatSettlement,
  HighlightPendingSettlement,
  HighlightPickIdentity,
  HighlightRecordedCallDraft,
  HighlightRecordedCallInput,
  HighlightRecordedReply,
  HighlightSettledCharge,
} from '../types/highlight-models.types';
import {
  highlightInvalidReply,
  highlightPausedForCredit,
  highlightPickInvalidReply,
  highlightRefused,
  highlightRejectionResult,
  highlightTransient,
  highlightUnknownResult,
  isHighlightUnusableCode,
} from '../utilities/highlight-call-failure.utility';
import {
  highlightStorableReply,
  parseHighlightReply,
} from '../utilities/highlight-model-reply.utility';
import {
  highlightCutOffReply,
  highlightCutOffRetryTokens,
  isHighlightCutOffReply,
} from '../utilities/highlight-cut-off.utility';
import { highlightPickOwedCharge } from '../utilities/highlight-pick-owed.utility';
import { assertHighlightModelRequest } from '../utilities/highlight-model-request.utility';
import {
  highlightBilledOutputTokens,
  highlightProviderCostMicroUsd,
} from '../utilities/highlight-provider-cost.utility';
import {
  HIGHLIGHT_MODEL_REPAIR_INSTRUCTION,
  HIGHLIGHT_MODEL_REPAIR_SUFFIX,
} from '../../contracts/constants/highlight-model-call.constants';
import {
  HIGHLIGHT_CALL_PRICING_PORT,
  HIGHLIGHT_MODEL_SPEND_PORT,
  HIGHLIGHT_PICK_LEASE_PORT,
} from '../../contracts/constants/highlight-tokens.constants';
import type { HighlightCallPricingPort } from '../../contracts/ports/highlight-call-pricing.port';
import type { HighlightModelSpendPort } from '../../contracts/ports/highlight-model-spend.port';
import type { HighlightPickLeasePort } from '../../contracts/ports/highlight-pick-lease.port';
import type { HighlightModelRate } from '../../contracts/types/highlight-pricing.types';
import { HighlightAbsorbedCostManager } from './highlight-absorbed-cost.manager';
import { HighlightPickSettlementManager } from './highlight-pick-settlement.manager';
import { HighlightPlatformPickManager } from './highlight-platform-pick.manager';

/**
 * One pick call, in the order of the port's contract: replay a stored record. A job the platform
 * pays for (Free) then goes to HighlightPlatformPickManager. Every other job is billed to the user,
 * for usable replies only (ADR-250): reserve the call's maximum, call chat (which holds and charges
 * nothing), validate, store the reply, tell chat to charge, settle. A reply that cannot be used is
 * given back to the user and booked as the platform's cost, and is asked for once more, with its
 * own reservation and its own chat request id.
 *
 * One billed pick of a user runs at a time (HIGHLIGHT_PICK_LEASE_PORT, ADR-257): chat checks the
 * daily token window before the call and counts the reply only at its charge, so the turn is held
 * from the attempt's start to its charge or release, and for the charge of a replayed reply. The
 * turn is taken before anything is reserved, so a waiting pick holds no money. A turn that does not
 * come is retried later like any transient failure.
 */
@Injectable()
export class HighlightPickedCallManager {
  private readonly logger = new Logger(HighlightPickedCallManager.name);

  constructor(
    private readonly calls: HighlightModelCallRepository,
    private readonly chat: HighlightChatGenerateClient,
    private readonly platformPicks: HighlightPlatformPickManager,
    private readonly absorbed: HighlightAbsorbedCostManager,
    private readonly settlement: HighlightPickSettlementManager,
    @Inject(HIGHLIGHT_MODEL_SPEND_PORT) private readonly spend: HighlightModelSpendPort,
    @Inject(HIGHLIGHT_CALL_PRICING_PORT) private readonly pricing: HighlightCallPricingPort,
    @Inject(HIGHLIGHT_PICK_LEASE_PORT) private readonly lease: HighlightPickLeasePort,
  ) {}

  async invoke<TReply>(
    request: HighlightPickedModelRequest<TReply>,
  ): Promise<HighlightModelResult<TReply>> {
    assertHighlightModelRequest(request);
    const stored = await this.calls.findByRequestId(request.requestId);
    if (stored !== null) return this.replayInTurn(request, stored);
    if (request.signal.aborted) return highlightTransient();
    if (isHighlightPlatformPaidPlan(await this.calls.jobPlanSlug(request.jobId))) {
      return this.platformPicks.invoke(request);
    }
    const rate = await this.pricing.rateFor(request.provider, request.model);
    if (rate === null) return highlightTransient();
    if (!rate.isPriced || rate.isFallbackRate) {
      return highlightRefused(HighlightErrorCode.HIGHLIGHT_MODEL_NOT_PRICED);
    }
    // ADR-305: the platform's own path takes the call once the user's unpaid calls reached their daily limit.
    // That limit is ours: it never fails a job, and a call the platform pays for adds nothing to the user's charge.
    if (await this.absorbed.dailyLimitReached(request)) return this.platformPicks.invoke(request);
    const first = await this.attempt(request, rate, request.requestId, request.prompt.user, false);
    if (first.kind !== HighlightModelResultKind.INVALID_REPLY || request.signal.aborted)
      return first;
    // A reply cut off by our own output limit is asked once more with more room (ADR-305).
    const retried =
      first.cutOff === true
        ? { ...request, maxOutputTokens: highlightCutOffRetryTokens(request.maxOutputTokens) }
        : request;
    return this.attempt(
      retried,
      rate,
      `${request.requestId}${HIGHLIGHT_MODEL_REPAIR_SUFFIX}`,
      `${request.prompt.user}\n\n${HIGHLIGHT_MODEL_REPAIR_INSTRUCTION}`,
      true,
    );
  }

  /** One dial, alone among the user's billed picks. */
  private attempt<TReply>(
    request: HighlightPickedModelRequest<TReply>,
    rate: HighlightModelRate,
    chatRequestId: string,
    userPrompt: string,
    finalTry: boolean,
  ): Promise<HighlightModelResult<TReply>> {
    return this.inTurn(request, () =>
      this.attemptDial(request, rate, chatRequestId, userPrompt, finalTry),
    );
  }

  /** A stored reply whose charge is still pending counts tokens at chat: it waits for its turn. */
  private replayInTurn<TReply>(
    request: HighlightPickedModelRequest<TReply>,
    stored: HighlightModelCall,
  ): Promise<HighlightModelResult<TReply>> {
    const owesCharge = highlightPendingSettlementSchema.safeParse(stored.pendingSettlement).success;
    return owesCharge
      ? this.inTurn(request, () => this.replay(request, stored))
      : this.replay(request, stored);
  }

  private async inTurn<TReply>(
    request: HighlightPickedModelRequest<TReply>,
    work: () => Promise<HighlightModelResult<TReply>>,
  ): Promise<HighlightModelResult<TReply>> {
    const giveBack = await this.lease.acquire(request.userId, request.signal);
    if (giveBack === null) return highlightTransient();
    try {
      return await work();
    } finally {
      await giveBack();
    }
  }

  private async attemptDial<TReply>(
    request: HighlightPickedModelRequest<TReply>,
    rate: HighlightModelRate,
    chatRequestId: string,
    userPrompt: string,
    finalTry: boolean,
  ): Promise<HighlightModelResult<TReply>> {
    // Another holder of this request id may have answered while this one waited for its turn.
    const stored = await this.calls.findByRequestId(request.requestId);
    if (stored !== null) return this.replay(request, stored);
    const refusal = await this.absorbed.refusalFor(request);
    if (refusal !== null) return refusal;
    const maximum = this.pricing.maxCallMicroUsd(rate, {
      // The separator chat puts between the two prompts when it sizes its hold.
      promptChars: request.prompt.system.length + userPrompt.length + 1,
      imageCount: request.images.length,
      maxOutputTokens: highlightPickMaxOutputTokens(request, request.maxOutputTokens),
    });
    const reservation = await this.spend.reserveModelSpend(
      request.jobId,
      request.requestId,
      maximum,
    );
    if (reservation.kind === HighlightSpendOutcomeKind.PAUSED) {
      return { kind: HighlightModelResultKind.PAUSED, reason: reservation.reason };
    }
    const { ticket } = reservation;
    const dialKey = await this.absorbed.openDial(request, chatRequestId);
    if (typeof dialKey !== 'string') {
      await this.spend.settleSpend(ticket, 0n);
      return dialKey;
    }
    const dial = { ticket, dialKey, chatRequestId, rate, startedAt: Date.now(), finalTry };
    let outcome: HighlightChatOutcome;
    try {
      outcome = await this.chat.generate(request, chatRequestId, userPrompt);
    } catch (error: unknown) {
      // Nothing was sent: chat's client turns every failure of a sent call into an outcome.
      await this.absorbed.discard(dialKey);
      await this.spend.settleSpend(ticket, 0n);
      throw error;
    }
    return outcome.kind === HighlightChatOutcomeKind.OK
      ? this.accept(request, dial, outcome.answer)
      : this.unanswered(request, dial, outcome);
  }

  /**
   * No reply. The user is never charged for it: chat charges only when live says so. What the
   * platform may have been billed is booked.
   */
  private async unanswered<TReply>(
    request: HighlightPickedModelRequest<TReply>,
    dial: HighlightBilledDial,
    outcome: HighlightCallFailureOutcome,
  ): Promise<HighlightModelFailure | HighlightModelPaused> {
    const rejected = outcome.kind === HighlightChatOutcomeKind.REJECTED ? outcome : null;
    const unusable = isHighlightUnusableCode(rejected?.code ?? null);
    if (unusable || outcome.kind === HighlightChatOutcomeKind.UNKNOWN) {
      await this.book(request, dial, null, unusable);
    } else {
      await this.absorbed.discard(dial.dialKey);
    }
    await this.spend.settleSpend(dial.ticket, 0n);
    if (unusable) return highlightPickInvalidReply();
    return rejected === null
      ? highlightUnknownResult(outcome)
      : highlightRejectionResult(rejected.status, rejected.code);
  }

  private async accept<TReply>(
    request: HighlightPickedModelRequest<TReply>,
    dial: HighlightBilledDial,
    answer: HighlightChatAnswer,
  ): Promise<HighlightModelResult<TReply>> {
    const parsed = parseHighlightReply(answer.content, request.schema);
    if (!parsed.ok) return this.reject(request, dial, answer);
    const record = {
      requestId: request.requestId,
      jobId: request.jobId,
      stage: request.stage,
      provider: request.provider,
      model: request.model,
      reply: highlightStorableReply(parsed.value),
      inputTokens: answer.inputTokens,
      outputTokens: answer.outputTokens,
    };
    if (answer.settlement === null) return this.alreadyCharged(request, dial, answer, record);
    const pending: HighlightPendingSettlement = {
      chatRequestId: dial.chatRequestId,
      dialKey: dial.dialKey,
      settlement: answer.settlement,
    };
    const recorded = await this.recordOrRelease(request, dial, answer.settlement, {
      ...record,
      // What counts while the charge is pending.
      chargedMicroUsd: dial.ticket.reservedMicroUsd,
      costDisclosed: false,
      pendingSettlement: pending,
    });
    if (!recorded) return this.lostRace(request, dial, answer.settlement);
    const charge = await this.settlement.charge(this.recordedReply(request, dial), pending);
    return charge === null
      ? this.unsettled()
      : this.success(request, parsed.value, answer, charge, false);
  }

  /**
   * Nothing is charged for a reply that cannot be used: it is booked as the platform's cost first,
   * then the user's hold is given back.
   */
  private async reject<TReply>(
    request: HighlightPickedModelRequest<TReply>,
    dial: HighlightBilledDial,
    answer: HighlightChatAnswer,
  ): Promise<HighlightModelFailure | HighlightModelPaused> {
    // ADR-305: a reply that used all its output room was cut off by OUR limit: booked to no user, no strike.
    const cutOff =
      !answer.clamped &&
      isHighlightCutOffReply(request.maxOutputTokens, highlightBilledOutputTokens(answer));
    await this.book(request, dial, answer, true, cutOff);
    if (answer.settlement !== null) await this.release(request, dial, answer.settlement);
    // A chat that charged by itself (no hold left to give back) counts what it says the user paid.
    await this.spend.settleSpend(
      dial.ticket,
      answer.settlement === null ? answer.costMicroUsd : 0n,
    );
    // A reply cut by the balance cannot be repaired by asking again.
    if (answer.clamped) return highlightPausedForCredit();
    return cutOff ? highlightCutOffReply(dial.finalTry) : highlightPickInvalidReply();
  }

  /** A reply that cannot be stored was never delivered: the user is not charged for it. */
  private async recordOrRelease<TReply>(
    request: HighlightPickedModelRequest<TReply>,
    dial: HighlightBilledDial,
    settlement: HighlightChatSettlement,
    record: HighlightRecordedCallInput,
  ): Promise<boolean> {
    try {
      return await this.calls.record(
        record,
        highlightPickOwedCharge(request, dial.chatRequestId, settlement),
      );
    } catch (error: unknown) {
      await this.book(request, dial, null, false);
      await this.release(request, dial, settlement);
      await this.spend.settleSpend(dial.ticket, 0n);
      throw error;
    }
  }

  /** Another holder stored this request id first: its reply stands, and so does its hold. */
  private async lostRace<TReply>(
    request: HighlightPickedModelRequest<TReply>,
    dial: HighlightBilledDial,
    settlement: HighlightChatSettlement,
  ): Promise<HighlightModelResult<TReply>> {
    this.logger.warn(`a record already exists requestId=${request.requestId}`);
    const first = await this.calls.findByRequestId(request.requestId);
    if (first === null) return highlightTransient();
    const theirs = highlightPendingSettlementSchema.safeParse(first.pendingSettlement);
    // auth gives two dials of one id the same open hold: never release the winner's.
    if (theirs.success && theirs.data.settlement.reservationId !== settlement.reservationId) {
      await this.release(request, dial, settlement);
    }
    return this.replay(request, first);
  }

  /** A chat that did not hold for us already charged: record and count what it says. */
  private async alreadyCharged<TReply>(
    request: HighlightPickedModelRequest<TReply>,
    dial: HighlightBilledDial,
    answer: HighlightChatAnswer,
    record: HighlightRecordedCallDraft,
  ): Promise<HighlightModelResult<TReply>> {
    this.logger.error(`chat charged before live could judge the reply jobId=${request.jobId}`);
    await this.absorbed.discard(dial.dialKey);
    const charged = answer.costMicroUsd ?? dial.ticket.reservedMicroUsd;
    try {
      await this.calls.record({
        ...record,
        chargedMicroUsd: charged,
        costDisclosed: answer.costMicroUsd !== null,
      });
    } catch (error: unknown) {
      await this.spend.settleSpend(dial.ticket, answer.costMicroUsd);
      throw error;
    }
    const counted = await this.spend.settleSpend(dial.ticket, answer.costMicroUsd);
    const value = request.schema.parse(record.reply);
    return this.success(
      request,
      value,
      answer,
      { counted, costMicroUsd: answer.costMicroUsd },
      false,
    );
  }

  /**
   * The stored reply is validated again: a schema that changed refuses a stale record. A reply
   * whose charge is still pending is charged now, or its hold given back when it cannot be used.
   */
  private async replay<TReply>(
    request: HighlightPickedModelRequest<TReply>,
    stored: HighlightModelCall,
  ): Promise<HighlightModelResult<TReply>> {
    if (
      stored.jobId !== request.jobId ||
      stored.provider !== request.provider ||
      stored.model !== request.model
    ) {
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_INVALID_STATE);
    }
    const parsed = request.schema.safeParse(stored.reply);
    const pending = highlightPendingSettlementSchema.safeParse(stored.pendingSettlement);
    if (!parsed.success) {
      if (pending.success) {
        await this.settlement.abandon(
          { ...this.identityOf(request), chargedMicroUsd: stored.chargedMicroUsd },
          pending.data,
        );
      }
      return highlightInvalidReply();
    }
    let charge: HighlightSettledCharge = {
      counted: stored.chargedMicroUsd,
      costMicroUsd: stored.costDisclosed ? stored.chargedMicroUsd : null,
    };
    if (pending.success) {
      const settled = await this.settlement.charge(
        { ...this.identityOf(request), chargedMicroUsd: stored.chargedMicroUsd },
        pending.data,
      );
      if (settled === null) return this.unsettled();
      charge = settled;
    }
    return this.success(request, parsed.data, stored, charge, true);
  }

  private success<TReply>(
    request: HighlightPickedModelRequest<TReply>,
    value: TReply,
    tokens: { inputTokens: number | null; outputTokens: number | null },
    charge: HighlightSettledCharge,
    replayed: boolean,
  ): HighlightModelResult<TReply> {
    return {
      kind: HighlightModelResultKind.OK,
      value,
      provider: request.provider,
      model: request.model,
      inputTokens: tokens.inputTokens,
      outputTokens: tokens.outputTokens,
      costMicroUsd: charge.costMicroUsd,
      chargedMicroUsd: charge.counted,
      replayed,
    };
  }

  /** The reply is stored and chat did not confirm the charge: the unit is retried and replays it. */
  private unsettled(): HighlightModelFailure {
    return highlightTransient(HighlightErrorCode.HIGHLIGHT_BILLING_UNAVAILABLE);
  }

  private book<TReply>(
    request: HighlightPickedModelRequest<TReply>,
    dial: HighlightBilledDial,
    answer: HighlightChatAnswer | null,
    unusableReply: boolean,
    cutOff = false,
  ): Promise<void> {
    return this.absorbed.book(dial.dialKey, {
      userId: request.userId,
      costMicroUsd: answer === null ? null : highlightProviderCostMicroUsd(dial.rate, answer),
      unusableReply: unusableReply && !cutOff,
      ...(cutOff ? { systemFault: true } : {}),
      inputTokens: answer?.inputTokens ?? null,
      outputTokens: answer === null ? null : highlightBilledOutputTokens(answer),
      latencyMs: Date.now() - dial.startedAt,
    });
  }

  private release<TReply>(
    request: HighlightPickedModelRequest<TReply>,
    dial: HighlightBilledDial,
    settlement: HighlightChatSettlement,
  ): Promise<void> {
    return this.settlement.release(
      request.userId,
      { chatRequestId: dial.chatRequestId, settlement },
      request,
    );
  }

  private identityOf<TReply>(request: HighlightPickedModelRequest<TReply>): HighlightPickIdentity {
    const { requestId, jobId, userId, provider, model } = request;
    return { requestId, jobId, userId, provider, model };
  }

  private recordedReply<TReply>(
    request: HighlightPickedModelRequest<TReply>,
    dial: HighlightBilledDial,
  ): HighlightRecordedReply {
    return { ...this.identityOf(request), chargedMicroUsd: dial.ticket.reservedMicroUsd };
  }
}
