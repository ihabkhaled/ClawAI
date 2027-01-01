import { isUniqueViolation } from '@claw/shared-utilities';
import { Injectable, Logger } from '@nestjs/common';

import { LiveChargeKind } from '../../../generated/prisma';
import { LiveBillingRepository } from '../repositories/live-billing.repository';
import { liveUsageMonth } from '../utilities/live-billing.utility';

/**
 * A run that FAILED gives back the free seconds of every viewer whose product never arrived
 * (owner 2026-12-30): a one-click summary always (its report is the product), a watched run only
 * when it wrote no summary card. Each FREE charge gets one CORRECTION row (the ledger stays
 * immutable), and seconds not settled yet are dropped so they are never charged.
 *
 * Paid charges are not reversed here: money already taken stays.
 */
@Injectable()
export class LiveFailedRunRefundManager {
  private readonly logger = new Logger(LiveFailedRunRefundManager.name);

  constructor(private readonly repository: LiveBillingRepository) {}

  async refund(runId: string): Promise<number> {
    const delivered = await this.repository.runDeliveredSummary(runId);
    let seconds = 0;
    for (const session of await this.repository.findRunSessions(runId)) {
      if (delivered && !session.summary) continue;
      await this.repository.dropPendingSeconds(session.id);
      for (const charge of await this.repository.findFreeCharges(session.id, runId)) {
        seconds += await this.reverse(charge, session.id);
      }
    }
    if (seconds > 0) {
      this.logger.log(`run ${runId} failed: ${String(seconds)} free seconds given back`);
    }
    return seconds;
  }

  private async reverse(
    charge: Awaited<ReturnType<LiveBillingRepository['findFreeCharges']>>[number],
    sessionId: string,
  ): Promise<number> {
    try {
      await this.repository.transaction(async (tx) => {
        await this.repository.createCharge(tx, {
          idempotencyKey: `refund:${charge.idempotencyKey}`,
          userId: charge.userId,
          sessionId,
          runId: charge.runId,
          kind: LiveChargeKind.CORRECTION,
          seconds: -charge.seconds,
          microUsd: 0n,
          reservationId: null,
          policyVersion: charge.policyVersion,
          correctsId: charge.id,
        });
        await this.repository.giveBackFreeSeconds(
          tx,
          charge.userId,
          liveUsageMonth(charge.createdAt),
          charge.seconds,
        );
      });
      return charge.seconds;
    } catch (error: unknown) {
      // Already given back: the key is unique.
      if (isUniqueViolation(error)) return 0;
      throw error;
    }
  }
}
