import { HttpStatus, Logger } from '@nestjs/common';
import type { PaygFinalizeOutcome } from '@claw/shared-types';
import type { PaygHold } from '@claw/shared-entitlements';
import { BusinessException } from '../../../common/errors';
import {
  INTERNAL_GENERATE_CODE_SETTLEMENT_UNCONFIRMED,
  INTERNAL_GENERATE_PLAN_GATED_SURFACES,
  INTERNAL_GENERATE_QUOTA_ONLY_SURFACES,
} from '../constants/internal-generate.constants';
import type { InternalGenerateSettleDto } from '../dto/internal-generate-settle.dto';
import { InternalGenerateSettlementVerdict } from '../enums/internal-generate-settlement-verdict.enum';
import { InternalGenerateSettlement } from '../enums/internal-generate-settlement.enum';
import type { AccessControlService } from '../services/access-control.service';
import type {
  ChokepointLedger,
  InternalGenerateArgs,
  InternalGenerateReply,
  InternalGenerateResponse,
  InternalGenerateSettleResponse,
  InternalGenerateUsageOwner,
  PreparedInternalGenerate,
} from '../types/internal-generate.types';
import type { ChokepointUsage } from '../types/payg.types';
import { estimateCancelledStreamUsage } from '../utilities/cancelled-stream-usage.utility';
import { paygUnmeteredHold, settledHoldIds } from '../utilities/payg-metering.utility';

/**
 * The money side of an internal generate call: finalize or release the hold,
 * then count the tokens. The usage record, the finalize and the thinking record
 * are the chat chokepoint's own (`ChokepointLedger`), so both paths bill alike.
 */
export class InternalGenerateSettlementManager {
  private readonly logger = new Logger(InternalGenerateSettlementManager.name);

  constructor(
    private readonly accessControlService: AccessControlService,
    private readonly ledger: ChokepointLedger,
  ) {}

  /**
   * The second half of a caller-settled call (ADR-250). CHARGE settles the named hold on the usage
   * `generate` reported and counts the tokens once; RELEASE gives it back and counts nothing. Both
   * can be repeated: auth settles a hold once. An unanswered CHARGE is a 503 the caller repeats.
   */
  async settleCallerGenerate(
    dto: InternalGenerateSettleDto,
  ): Promise<InternalGenerateSettleResponse> {
    const { reservationId, usage, toolCalls } = dto.settlement;
    const hold: PaygHold =
      reservationId === null
        ? paygUnmeteredHold(usage.completionTokens)
        : { ...paygUnmeteredHold(usage.completionTokens), metered: true, reservationId };
    const isCharge = dto.verdict === InternalGenerateSettlementVerdict.CHARGE;
    this.logger.log(
      `settleCallerGenerate: verdict=${dto.verdict} surface=${dto.surface} requestId=${dto.requestId} ${dto.provider}/${dto.model}`,
    );
    if (!isCharge) {
      if (hold.metered) await this.accessControlService.releaseCredit(hold, 'PROVIDER_ERROR');
      return { settled: false };
    }
    const outcome = hold.metered
      ? await this.accessControlService.finalizeCredit(hold, usage, { toolCalls })
      : undefined;
    if (hold.metered && outcome === undefined) {
      throw new BusinessException(
        'The credit hold could not be settled yet',
        INTERNAL_GENERATE_CODE_SETTLEMENT_UNCONFIRMED,
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }
    this.recordInternalGenerateUsage(
      { userId: dto.userId, surface: dto.surface },
      {
        inputTokens: usage.promptTokens,
        outputTokens: usage.completionTokens,
        provider: dto.provider,
        model: dto.model,
      },
      hold,
      outcome,
    );
    const settledCost = this.ledger.disclosableCostOf(hold, outcome);
    return {
      settled: outcome?.settled ?? true,
      ...(settledCost === undefined ? {} : { costMicroUsd: settledCost }),
    };
  }

  /** The reply of a caller-settled call: the hold stays open and nothing is counted yet. */
  private heldForCaller(hold: PaygHold, response: InternalGenerateReply): InternalGenerateResponse {
    return {
      content: response.content,
      provider: response.provider,
      model: response.model,
      inputTokens: response.inputTokens,
      outputTokens: response.outputTokens,
      durationMs: response.latencyMs,
      clamped: hold.clamped,
      ...(response.unreportedOutputTokens === undefined
        ? {}
        : { unreportedOutputTokens: response.unreportedOutputTokens }),
      settlement: {
        reservationId: hold.metered ? hold.reservationId : null,
        usage: this.ledger.paygUsageOf(response),
        toolCalls: 0,
      },
    };
  }

  async settleInternalGenerate(
    args: InternalGenerateArgs,
    hold: PaygHold,
    response: InternalGenerateReply,
  ): Promise<InternalGenerateResponse> {
    // Only thinking that led to no answer is left to record (ADR-357). A platform-paid caller books its own cost.
    if (args.platformPaid !== true) {
      this.ledger.recordUnbilledThinking(args.userId, response, args.surface);
    }
    if (args.settlement === InternalGenerateSettlement.CALLER) {
      return this.heldForCaller(hold, response);
    }
    const outcome = await this.ledger.finalizePaygHold(hold, response);
    this.recordInternalGenerateUsage(args, response, hold, outcome);
    const settledCost = this.ledger.disclosableCostOf(hold, outcome);
    const settledReservationIds = settledHoldIds(hold, outcome);
    return {
      content: response.content,
      provider: response.provider,
      model: response.model,
      inputTokens: response.inputTokens,
      outputTokens: response.outputTokens,
      durationMs: response.latencyMs,
      clamped: hold.clamped,
      ...(settledCost === undefined ? {} : { costMicroUsd: settledCost }),
      ...(settledReservationIds.length === 0 ? {} : { settledReservationIds }),
      // The caller pays the provider, so it is also told the billed tokens that are in no other count.
      ...(args.platformPaid === true
        ? {
            platformPaid: true as const,
            ...(response.unreportedOutputTokens === undefined
              ? {}
              : { unreportedOutputTokens: response.unreportedOutputTokens }),
          }
        : {}),
    };
  }

  /**
   * Moves the token quota for one settled internal call. auth's credit settlement does not touch the token
   * windows, so without this a surface checks a quota it never uses up.
   *
   * A surface counts exactly where chat checks its quota (`INTERNAL_GENERATE_PLAN_GATED_SURFACES`). Once per
   * settled call: `settled: false` means another call with the same request id shared this hold and settled it,
   * and it was counted there. No reply (an unmetered call, a failed settle) is still a model call that ran.
   */
  private recordInternalGenerateUsage(
    args: InternalGenerateUsageOwner,
    usage: ChokepointUsage,
    hold: PaygHold,
    outcome: PaygFinalizeOutcome | undefined,
  ): void {
    const counted =
      INTERNAL_GENERATE_PLAN_GATED_SURFACES.includes(args.surface) ||
      INTERNAL_GENERATE_QUOTA_ONLY_SURFACES.includes(args.surface);
    if (args.platformPaid === true || !counted || outcome?.settled === false) {
      return;
    }
    void this.ledger.recordChokepointUsage(args.userId, usage, settledHoldIds(hold, outcome));
  }

  /** A cancel after text: credit and token quota both settle on the same streamed-character estimate. */
  async settleCancelledGenerate(
    request: InternalGenerateArgs,
    prepared: PreparedInternalGenerate,
    streamedChars: number,
  ): Promise<void> {
    const estimate = estimateCancelledStreamUsage({
      streamedChars,
      promptText: prepared.promptTextForEstimate,
      outputCeilingTokens: prepared.cappedMaxTokens,
    });
    const usage = { ...estimate, promptTokens: estimate.promptTokens + prepared.imagePromptTokens };
    const outcome = await this.accessControlService.finalizeCredit(prepared.hold, {
      ...usage,
      cachedPromptTokens: 0,
      reasoningTokens: 0,
    });
    this.recordInternalGenerateUsage(
      request,
      {
        inputTokens: usage.promptTokens,
        outputTokens: usage.completionTokens,
        provider: prepared.provider,
        model: prepared.model,
      },
      prepared.hold,
      outcome,
    );
  }
}
