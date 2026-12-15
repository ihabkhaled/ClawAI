import { randomUUID } from 'node:crypto';

import { Inject, Injectable, Logger } from '@nestjs/common';
import { HighlightErrorCode } from '@claw/shared-types';
import { geminiThinkingSetting } from '@claw/shared-utilities';

import {
  HIGHLIGHT_MODEL_REPAIR_INSTRUCTION,
  HIGHLIGHT_MODEL_REPAIR_SUFFIX,
} from '../../contracts/constants/highlight-model-call.constants';
import {
  HIGHLIGHT_CALL_PRICING_PORT,
  HIGHLIGHT_TOKEN_METER_PORT,
} from '../../contracts/constants/highlight-tokens.constants';
import { HighlightTokenReserveKind } from '../../contracts/enums/highlight-token-reserve-kind.enum';
import { HighlightModelResultKind } from '../../contracts/enums/highlight-model-result-kind.enum';
import type { HighlightCallPricingPort } from '../../contracts/ports/highlight-call-pricing.port';
import type { HighlightTokenMeterPort } from '../../contracts/ports/highlight-token-meter.port';
import type {
  HighlightModelFailure,
  HighlightModelPaused,
  HighlightModelResult,
  HighlightPickedModelRequest,
} from '../../contracts/types/highlight-model.types';
import type { HighlightModelRate } from '../../contracts/types/highlight-pricing.types';
import type { HighlightTokenHold } from '../../contracts/types/highlight-token.types';
import { highlightCallTokenBound } from '../../contracts/utilities/highlight-token-estimate.utility';
import { HighlightChatGenerateClient } from '../clients/highlight-chat-generate.client';
import { HIGHLIGHT_UNPAID_DIALS_PER_REQUEST } from '../constants/highlight-absorbed.constants';
import { HIGHLIGHT_PLATFORM_PICK_KEY_PREFIX } from '../constants/highlight-models.constants';
import { HighlightBudgetOutcome } from '../enums/highlight-budget-outcome.enum';
import { HighlightChatOutcomeKind } from '../enums/highlight-chat-outcome-kind.enum';
import { HighlightModelCallRepository } from '../repositories/highlight-model-call.repository';
import { HighlightPlatformBudgetService } from '../services/highlight-platform-budget.service';
import type {
  HighlightCallFailureOutcome,
  HighlightChatAnswer,
  HighlightChatOutcome,
  HighlightPlatformPickDial,
} from '../types/highlight-models.types';
import {
  highlightPausedForTokens,
  highlightPickInvalidReply,
  highlightPlatformPickFailure,
  highlightRefused,
  highlightTransient,
  isHighlightNotDialled,
  isHighlightUnusableCode,
  withHighlightPickFault,
} from '../utilities/highlight-call-failure.utility';
import { HIGHLIGHT_PICK_FAULT_DIALLED_OUT } from '../constants/highlight-fallback.constants';
import {
  highlightStorableReply,
  parseHighlightReply,
} from '../utilities/highlight-model-reply.utility';
import { highlightBilledOutputTokens } from '../utilities/highlight-provider-cost.utility';
import {
  highlightCutOffReply,
  highlightCutOffRetryTokens,
  isHighlightCutOffReply,
} from '../utilities/highlight-cut-off.utility';
import { highlightPlatformPickCostMicroUsd } from '../utilities/highlight-platform-pick-cost.utility';
import { highlightPlatformReservationMicroUsd } from '../utilities/highlight-platform-reservation.utility';
import { HighlightAbsorbedCostManager } from './highlight-absorbed-cost.manager';
import { HighlightModelAdmissionManager } from './highlight-model-admission.manager';

/**
 * A pick the platform pays for (a Free job), with any provider the Free plan allows. It goes to
 * chat's internal generate with `platformPaid: true`: no wallet is held, chat reads and counts no
 * token quota (live does, below), chat re-checks the pick on every call, and nothing is added to what the user spent. What
 * bounds it: the pick is checked here first, the Free daily cap is reserved before the call, a
 * request id is dialled at most three times (chat keeps no replay for these calls; live's record is
 * the only one), and the limits on unpaid calls apply (ADR-250): a model that keeps failing the job
 * is not called again, and one user's unpaid calls have a daily limit. It never pauses a job:
 * nothing here is something the user could fix. Every dial that may have been billed keeps a
 * HighlightProviderCost row.
 *
 * The user's daily token allowance is still theirs (ADR-257): each dial holds its tokens before
 * the call, counts the reported usage once the reply is usable, and gives the hold back for a reply
 * that is not (an unusable reply is never counted, as for a billed job). An empty window pauses
 * the job on TOKENS; a meter that cannot answer is retried and never reads as free.
 */
@Injectable()
export class HighlightPlatformPickManager {
  private readonly logger = new Logger(HighlightPlatformPickManager.name);

  constructor(
    private readonly calls: HighlightModelCallRepository,
    private readonly chat: HighlightChatGenerateClient,
    private readonly admission: HighlightModelAdmissionManager,
    private readonly budget: HighlightPlatformBudgetService,
    private readonly absorbed: HighlightAbsorbedCostManager,
    @Inject(HIGHLIGHT_CALL_PRICING_PORT) private readonly pricing: HighlightCallPricingPort,
    @Inject(HIGHLIGHT_TOKEN_METER_PORT) private readonly tokens: HighlightTokenMeterPort,
  ) {}

  async invoke<TReply>(
    request: HighlightPickedModelRequest<TReply>,
  ): Promise<HighlightModelResult<TReply>> {
    const refusal = await this.pickRefusal(request);
    if (refusal !== null) return refusal;
    const rate = await this.pricing.rateFor(request.provider, request.model);
    if (rate === null) return highlightTransient();
    // Without the model's own price the cap would be blind.
    if (!rate.isPriced || rate.isFallbackRate) {
      return highlightRefused(HighlightErrorCode.HIGHLIGHT_MODEL_NOT_PRICED);
    }
    const first = await this.attempt(request, rate, {
      dialId: request.requestId,
      userPrompt: request.prompt.user,
      finalTry: false,
    });
    if (first.kind !== HighlightModelResultKind.INVALID_REPLY || request.signal.aborted)
      return first;
    // A reply cut off by our own output limit is asked once more with more room (ADR-305).
    const retried =
      first.cutOff === true
        ? { ...request, maxOutputTokens: highlightCutOffRetryTokens(request.maxOutputTokens) }
        : request;
    return this.attempt(retried, rate, {
      dialId: `${request.requestId}${HIGHLIGHT_MODEL_REPAIR_SUFFIX}`,
      userPrompt: `${request.prompt.user}\n\n${HIGHLIGHT_MODEL_REPAIR_INSTRUCTION}`,
      finalTry: true,
    });
  }

  /** What chat checks on every call too: still offered, priced, on the plan, sees. */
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
    rate: HighlightModelRate,
    dial: HighlightPlatformPickDial,
  ): Promise<HighlightModelResult<TReply>> {
    const blocked = await this.absorbed.refusalFor(request);
    if (blocked !== null) return blocked;
    const held = await this.holdTokens(request, dial);
    if (held.kind !== HighlightTokenReserveKind.HELD) return held.result;
    let result: HighlightModelResult<TReply>;
    try {
      result = await this.dialHeld(request, rate, dial);
    } catch (error: unknown) {
      await this.tokens.release(held.hold);
      throw error;
    }
    await this.closeHold(request, held.hold, result);
    return result;
  }

  /** The user's daily tokens for this dial, at the call's largest size (prompt, images, output, thinking room). */
  private async holdTokens<TReply>(
    request: HighlightPickedModelRequest<TReply>,
    dial: HighlightPlatformPickDial,
  ): Promise<
    | { kind: HighlightTokenReserveKind.HELD; hold: HighlightTokenHold }
    | {
        kind: HighlightTokenReserveKind.EMPTY | HighlightTokenReserveKind.UNAVAILABLE;
        result: HighlightModelFailure | HighlightModelPaused;
      }
  > {
    const reservation = await this.tokens.reserve({
      jobId: request.jobId,
      userId: request.userId,
      holdKey: dial.dialId,
      requestId: request.requestId,
      estimatedTokens: highlightCallTokenBound({
        // The separator chat puts between the two prompts.
        promptChars: request.prompt.system.length + dial.userPrompt.length + 1,
        imageCount: request.images.length,
        maxOutputTokens:
          request.maxOutputTokens +
          geminiThinkingSetting(request.provider, request.model).extraOutputTokens,
      }),
    });
    if (reservation.kind === HighlightTokenReserveKind.HELD) return reservation;
    if (reservation.kind === HighlightTokenReserveKind.EMPTY) {
      this.logger.warn(`the token allowance has no room jobId=${request.jobId}`);
      return { kind: reservation.kind, result: highlightPausedForTokens() };
    }
    // Never "free" and never a pause the user could not fix: the call is retried.
    return {
      kind: reservation.kind,
      result: highlightTransient(HighlightErrorCode.HIGHLIGHT_BILLING_UNAVAILABLE),
    };
  }

  /**
   * A usable reply counts the tokens the provider reported, as chat counts them; anything else
   * (unusable, failed, never sent) gives the hold back. The reply is already recorded when this
   * runs, so a crash in between is settled from the record by the sweep.
   */
  private async closeHold<TReply>(
    request: HighlightPickedModelRequest<TReply>,
    hold: HighlightTokenHold,
    result: HighlightModelResult<TReply>,
  ): Promise<void> {
    if (result.kind !== HighlightModelResultKind.OK) {
      await this.tokens.release(hold);
      return;
    }
    await this.tokens.settle(hold, {
      inputTokens: result.inputTokens ?? 0,
      outputTokens: result.outputTokens ?? 0,
      provider: request.provider,
      model: request.model,
    });
  }

  private async dialHeld<TReply>(
    request: HighlightPickedModelRequest<TReply>,
    rate: HighlightModelRate,
    dial: HighlightPlatformPickDial,
  ): Promise<HighlightModelResult<TReply>> {
    const keyPrefix = `${HIGHLIGHT_PLATFORM_PICK_KEY_PREFIX}${dial.dialId}#`;
    const idempotencyKey = `${keyPrefix}${randomUUID()}`;
    const reserved = await this.budget.reserve({
      // A Free job draws on the Free budget; a billed job sent here by its daily unpaid limit (ADR-305) on the other one.
      bucket: this.budget.bucketOf(await this.calls.jobPlanSlug(request.jobId)),
      reservedMicroUsd: highlightPlatformReservationMicroUsd(
        this.pricing,
        rate,
        { ...request, prompt: { system: request.prompt.system, user: dial.userPrompt } },
        { provider: request.provider, model: request.model },
      ),
      row: {
        idempotencyKey,
        jobId: request.jobId,
        stage: request.stage,
        provider: request.provider,
        model: request.model,
        units: request.images.length,
      },
      dialLimit: { keyPrefix, max: HIGHLIGHT_UNPAID_DIALS_PER_REQUEST },
    });
    if (reserved !== HighlightBudgetOutcome.RESERVED) return this.notReserved(request, reserved);
    const started = Date.now();
    const outcome = await this.chat.generate(request, dial.dialId, dial.userPrompt, true);
    if (isHighlightNotDialled(outcome)) {
      // An outage nobody was billed for: it uses up none of this request's dials.
      await this.budget.discard(idempotencyKey);
      return highlightTransient();
    }
    await this.settle(idempotencyKey, rate, outcome, Date.now() - started);
    if (outcome.kind !== HighlightChatOutcomeKind.OK) {
      return this.failed(request, idempotencyKey, rate, outcome, Date.now() - started);
    }
    if (!outcome.answer.platformPaid) {
      // chat must say it took nothing from the user: without that, the reply is not used.
      this.logger.error(`chat did not confirm a platform-paid call jobId=${request.jobId}`);
      return highlightTransient();
    }
    const result = await this.accept(request, outcome.answer, dial);
    if (result.kind === HighlightModelResultKind.INVALID_REPLY) {
      await this.bookUnusable(request, idempotencyKey, rate, outcome, {
        latencyMs: Date.now() - started,
        cutOff: result.cutOff === true,
      });
    }
    return result;
  }

  /** An empty or blocked answer is unusable; anything else that may be billed is booked too. */
  private async failed<TReply>(
    request: HighlightPickedModelRequest<TReply>,
    key: string,
    rate: HighlightModelRate,
    outcome: HighlightCallFailureOutcome,
    latencyMs: number,
  ): Promise<HighlightModelFailure> {
    if (
      outcome.kind === HighlightChatOutcomeKind.REJECTED &&
      isHighlightUnusableCode(outcome.code)
    ) {
      await this.bookUnusable(request, key, rate, outcome, { latencyMs, cutOff: false });
      return highlightPickInvalidReply();
    }
    if (outcome.kind === HighlightChatOutcomeKind.UNKNOWN) {
      await this.absorbed.book(key, {
        userId: request.userId,
        costMicroUsd: null,
        unusableReply: false,
        inputTokens: null,
        outputTokens: null,
        latencyMs,
      });
    }
    return highlightPlatformPickFailure(outcome);
  }

  private bookUnusable<TReply>(
    request: HighlightPickedModelRequest<TReply>,
    key: string,
    rate: HighlightModelRate,
    outcome: HighlightChatOutcome,
    facts: { latencyMs: number; cutOff: boolean },
  ): Promise<void> {
    const answer = outcome.kind === HighlightChatOutcomeKind.OK ? outcome.answer : null;
    return this.absorbed.book(key, {
      userId: request.userId,
      costMicroUsd: highlightPlatformPickCostMicroUsd(rate, outcome),
      unusableReply: !facts.cutOff,
      ...(facts.cutOff ? { systemFault: true } : {}),
      inputTokens: answer?.inputTokens ?? null,
      outputTokens: answer === null ? null : highlightBilledOutputTokens(answer),
      latencyMs: facts.latencyMs,
    });
  }

  private notReserved<TReply>(
    request: HighlightPickedModelRequest<TReply>,
    outcome: HighlightBudgetOutcome,
  ): HighlightModelFailure {
    if (outcome === HighlightBudgetOutcome.DIALLED_OUT) {
      this.logger.warn(`platform pick dialled out jobId=${request.jobId}`);
      return withHighlightPickFault(
        highlightRefused(HighlightErrorCode.HIGHLIGHT_MODEL_UNAVAILABLE),
        HIGHLIGHT_PICK_FAULT_DIALLED_OUT,
      );
    }
    this.logger.error(`the Free daily budget is spent jobId=${request.jobId}`);
    return highlightTransient(HighlightErrorCode.HIGHLIGHT_CAPACITY);
  }

  private settle(
    idempotencyKey: string,
    rate: HighlightModelRate,
    outcome: HighlightChatOutcome,
    latencyMs: number,
  ): Promise<void> {
    const answered =
      outcome.kind === HighlightChatOutcomeKind.OK && outcome.answer.platformPaid
        ? outcome.answer
        : null;
    return this.budget.settle(idempotencyKey, {
      costMicroUsd: highlightPlatformPickCostMicroUsd(rate, outcome),
      inputTokens: answered?.inputTokens ?? null,
      outputTokens: answered === null ? null : highlightBilledOutputTokens(answered),
      latencyMs,
      succeeded: answered !== null,
    });
  }

  /**
   * The record a replay reads. `costMicroUsd` is what the call cost the user: nothing. What the
   * platform paid stays in its own cost row and never travels to the caller.
   */
  private async accept<TReply>(
    request: HighlightPickedModelRequest<TReply>,
    answer: HighlightChatAnswer,
    dial: HighlightPlatformPickDial,
  ): Promise<HighlightModelResult<TReply>> {
    const parsed = parseHighlightReply(answer.content, request.schema);
    if (!parsed.ok) {
      return isHighlightCutOffReply(request.maxOutputTokens, highlightBilledOutputTokens(answer))
        ? highlightCutOffReply(dial.finalTry)
        : highlightPickInvalidReply();
    }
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
