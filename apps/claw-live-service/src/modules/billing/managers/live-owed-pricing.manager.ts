import { Injectable } from '@nestjs/common';

import { LiveChargeKind, type LiveOwedCharge } from '../../../generated/prisma';
import { LivePolicyService } from '../../policy/services/live-policy.service';
import { LIVE_OWED_FREE_KEY_SUFFIX } from '../constants/live-billing.constants';
import { LiveSettleConflictError } from '../errors/live-settle-conflict.error';
import { LiveBillingRepository } from '../repositories/live-billing.repository';
import { LiveOwedChargeRepository } from '../repositories/live-owed-charge.repository';
import type { LiveChargeInput } from '../types/live-billing.types';
import { liveBlockCostMicroUsd, liveUsageMonth } from '../utilities/live-billing.utility';
import { LivePlanResolverManager } from './live-plan-resolver.manager';

/**
 * Prices seconds a Live session closed with while the plan could not be read: that month's free
 * seconds first, then the paid rest only if the viewer had approved paying, never past the
 * session's cap. The ledger rows, the month and the owed row's price commit together, once.
 */
@Injectable()
export class LiveOwedPricingManager {
  constructor(
    private readonly policies: LivePolicyService,
    private readonly plans: LivePlanResolverManager,
    private readonly billing: LiveBillingRepository,
    private readonly owed: LiveOwedChargeRepository,
  ) {}

  /** What is due, in micro-USD. Throws while the plan is still unknown. */
  async price(row: LiveOwedCharge): Promise<bigint> {
    const policy = await this.policies.active();
    const plan = await this.plans.planPolicy(policy, row.userId);
    const month = row.usageMonth ?? liveUsageMonth(row.createdAt);
    const { freeSecondsUsed } = await this.billing.ensureMonth(row.userId, month);
    const free = Math.min(Math.max(0, plan.freeSecondsPerMonth - freeSecondsUsed), row.seconds);
    const paid = row.seconds - free;
    const full = row.paidApproved ? liveBlockCostMicroUsd(plan.paidMicroUsdPerMinute, paid) : 0n;
    const cap = row.capLeftMicroUsd;
    const due = cap !== null && full > cap ? cap : full;
    const entry = (
      idempotencyKey: string,
      kind: LiveChargeKind,
      seconds: number,
      microUsd: bigint,
    ): LiveChargeInput => ({
      idempotencyKey,
      userId: row.userId,
      sessionId: row.sessionId ?? '',
      runId: row.runId,
      kind,
      seconds,
      microUsd,
      reservationId: null,
      policyVersion: policy.version,
    });
    await this.billing.transaction(async (tx) => {
      if (!(await this.owed.price(tx, row.chargeKey, due))) {
        throw new LiveSettleConflictError('ALREADY_PRICED');
      }
      if (free > 0) {
        const taken = await this.billing.takeFreeSeconds(
          tx,
          row.userId,
          month,
          free,
          plan.freeSecondsPerMonth,
        );
        if (!taken) throw new LiveSettleConflictError('FREE_SECONDS_RACE');
        await this.billing.createCharge(
          tx,
          entry(`${row.chargeKey}${LIVE_OWED_FREE_KEY_SUFFIX}`, LiveChargeKind.FREE, free, 0n),
        );
      }
      if (due > 0n) {
        await this.billing.createCharge(tx, entry(row.chargeKey, LiveChargeKind.PAID, paid, due));
        await this.billing.addPaidSeconds(tx, row.userId, month, paid);
      }
    });
    return due;
  }
}
