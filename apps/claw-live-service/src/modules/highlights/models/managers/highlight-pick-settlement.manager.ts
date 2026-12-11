import { Inject, Injectable, Logger } from '@nestjs/common';
import type { HighlightModelRef } from '@claw/shared-types';

import { LiveOwedOutcome } from '../../../../generated/prisma';
import { HIGHLIGHT_MODEL_SPEND_PORT } from '../../contracts/constants/highlight-tokens.constants';
import type { HighlightModelSpendPort } from '../../contracts/ports/highlight-model-spend.port';
import { HighlightChatGenerateClient } from '../clients/highlight-chat-generate.client';
import { HIGHLIGHT_SETTLE_RETRY_DELAYS_MS } from '../constants/highlight-models.constants';
import { HighlightSettlementVerdict } from '../enums/highlight-settlement-verdict.enum';
import { HighlightModelCallRepository } from '../repositories/highlight-model-call.repository';
import type {
  HighlightHeldReply,
  HighlightPendingSettlement,
  HighlightRecordedReply,
  HighlightSettleAnswer,
  HighlightSettledCharge,
} from '../types/highlight-models.types';
import { HighlightAbsorbedCostManager } from './highlight-absorbed-cost.manager';

/**
 * The second half of a billed pick call (ADR-250): chat holds the user's credit, and only this
 * charges it, only for a reply that is stored. Every step can be repeated: chat and auth settle a
 * hold once, the record says whether anything is left to charge, and the job's reservation is
 * settled once. A crash anywhere charges the user at most once. auth gives an unsettled hold back
 * after 15 minutes; the reply was still delivered, so its row in `live_owed_charges` (written with
 * the record) stays open and the owed-charge collector takes it exactly once (ADR-280).
 */
@Injectable()
export class HighlightPickSettlementManager {
  private readonly logger = new Logger(HighlightPickSettlementManager.name);

  constructor(
    private readonly calls: HighlightModelCallRepository,
    private readonly chat: HighlightChatGenerateClient,
    private readonly absorbed: HighlightAbsorbedCostManager,
    @Inject(HIGHLIGHT_MODEL_SPEND_PORT) private readonly spend: HighlightModelSpendPort,
  ) {}

  /** Charges a recorded reply. Null when chat confirmed nothing: ask again later. */
  async charge(
    reply: HighlightRecordedReply,
    pending: HighlightPendingSettlement,
  ): Promise<HighlightSettledCharge | null> {
    const answer = await this.ask(reply, pending, HighlightSettlementVerdict.CHARGE);
    if (answer === null) return null;
    const costMicroUsd = answer.settled ? answer.costMicroUsd : null;
    // An undisclosed cost counts at the reserved maximum the record was written with.
    const counted = costMicroUsd ?? reply.chargedMicroUsd;
    await this.calls.markSettled(reply.requestId, costMicroUsd, counted);
    await this.spend.settleRecordedModelSpend(reply.jobId, reply.requestId, counted);
    if (answer.settled) {
      await this.calls.endOwed(pending.chatRequestId, LiveOwedOutcome.COLLECTED);
      await this.absorbed.discard(pending.dialKey);
    } else {
      // Settled before (a lost answer), or taken back after 15 minutes: the collector reads the
      // wallet record to tell which, and charges only when nothing was taken.
      this.logger.warn(`chat held nothing to charge, left owed jobId=${reply.jobId}`);
    }
    return { counted, costMicroUsd };
  }

  /**
   * A recorded reply that can no longer be used (the schema moved on) while its charge is pending:
   * the hold is given back, and the job counts nothing for it.
   */
  async abandon(reply: HighlightRecordedReply, pending: HighlightPendingSettlement): Promise<void> {
    await this.calls.endOwed(pending.chatRequestId, LiveOwedOutcome.NOTHING_DUE);
    await this.release(reply.userId, pending, reply);
    await this.calls.markSettled(reply.requestId, 0n, 0n);
    await this.spend.settleRecordedModelSpend(reply.jobId, reply.requestId, 0n);
  }

  /** Gives a hold back. Never throws: an unconfirmed release ends with auth's own sweep. */
  async release(
    userId: string,
    pending: HighlightHeldReply,
    model: HighlightModelRef,
  ): Promise<void> {
    await this.ask({ userId, ...model }, pending, HighlightSettlementVerdict.RELEASE);
  }

  /** Settling moves money at most once, so an unanswered question is asked again. */
  private async ask(
    who: HighlightModelRef & { userId: string },
    pending: HighlightHeldReply,
    verdict: HighlightSettlementVerdict,
  ): Promise<HighlightSettleAnswer | null> {
    const model = { provider: who.provider, model: who.model };
    let answer = await this.chat.settle(who.userId, pending, model, verdict);
    for (const delayMs of HIGHLIGHT_SETTLE_RETRY_DELAYS_MS) {
      if (answer !== null) break;
      await new Promise((resolve) => setTimeout(resolve, delayMs));
      answer = await this.chat.settle(who.userId, pending, model, verdict);
    }
    return answer;
  }
}
