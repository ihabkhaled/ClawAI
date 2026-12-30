import { Injectable } from '@nestjs/common';
import { type DeepResearchJobSize } from '@claw/shared-types';

import {
  DeepResearchAdmissionBilling,
  DeepResearchAdmissionState,
  DeepResearchExtensionState,
} from '../../../generated/prisma';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { DEEP_RESEARCH_NO_FROZEN_TERMS as NO_FROZEN_TERMS } from '../constants/deep-research-price-policy.constants';
import {
  type DeepResearchAdmissionRow,
  type DeepResearchTopUp,
} from '../types/deep-research-allowance.types';
import { chargedBillingOf } from '../utilities/deep-research-decision.utility';

/**
 * The memory behind idempotent admit and settle. Every transition is a conditional `updateMany` on the
 * state it expects, so two callers racing for the same step see exactly one winner.
 */
@Injectable()
export class DeepResearchAdmissionRepository {
  constructor(private readonly prisma: PrismaService) {}

  async find(userId: string, requestId: string): Promise<DeepResearchAdmissionRow | null> {
    return this.prisma.deepResearchAdmission.findUnique({
      where: { userId_requestId: { userId, requestId } },
    });
  }

  /** Inserts the PENDING claim; false when the (user, request id) row already exists. */
  async tryClaim(input: {
    userId: string;
    requestId: string;
    billing: DeepResearchAdmissionBilling;
    periodKey: string;
    size: DeepResearchJobSize;
    priceMicroUsd: bigint;
    pricePolicyVersion: number | null;
    now: Date;
  }): Promise<boolean> {
    const created = await this.prisma.deepResearchAdmission.createMany({
      data: [
        {
          userId: input.userId,
          requestId: input.requestId,
          billing: input.billing,
          state: DeepResearchAdmissionState.PENDING,
          periodKey: input.periodKey,
          size: input.size,
          priceMicroUsd: input.priceMicroUsd,
          pricePolicyVersion: input.pricePolicyVersion,
          claimedAt: input.now,
        },
      ],
      skipDuplicates: true,
    });
    return created.count === 1;
  }

  /**
   * Burns a request key nobody admitted (a RELEASE that arrived first): a RELEASED row with no slot and no
   * money, flagged as a tombstone, so a late admit with that key is refused. False when a row already exists.
   */
  async tombstone(input: {
    userId: string;
    requestId: string;
    periodKey: string;
    now: Date;
  }): Promise<boolean> {
    const created = await this.prisma.deepResearchAdmission.createMany({
      data: [
        {
          userId: input.userId,
          requestId: input.requestId,
          billing: DeepResearchAdmissionBilling.INCLUDED,
          state: DeepResearchAdmissionState.RELEASED,
          periodKey: input.periodKey,
          tombstone: true,
          claimedAt: input.now,
          settledAt: input.now,
        },
      ],
      skipDuplicates: true,
    });
    return created.count === 1;
  }

  /**
   * Takes over a QUOTED row (same attempt: nothing was held) or restarts a RELEASED row as a new attempt
   * (a new hold and a new credit request id: nothing of the released attempt is reused). A stale PENDING
   * claim is first abandoned to RELEASED and its slot and dollar given back, then restarted the same way.
   */
  async takeOver(
    row: DeepResearchAdmissionRow,
    input: {
      billing: DeepResearchAdmissionBilling;
      periodKey: string;
      size: DeepResearchJobSize;
      priceMicroUsd: bigint;
      pricePolicyVersion: number | null;
      now: Date;
    },
  ): Promise<boolean> {
    const restart = row.state === DeepResearchAdmissionState.RELEASED;
    // The terms belong to one attempt under one rule. Only a quote confirmed under its own rule keeps them.
    const newTerms = restart || row.pricePolicyVersion !== input.pricePolicyVersion;
    const moved = await this.prisma.deepResearchAdmission.updateMany({
      where: { id: row.id, state: row.state, claimedAt: row.claimedAt, attempt: row.attempt },
      data: {
        state: DeepResearchAdmissionState.PENDING,
        billing: input.billing,
        periodKey: input.periodKey,
        size: input.size,
        priceMicroUsd: input.priceMicroUsd,
        pricePolicyVersion: input.pricePolicyVersion,
        claimedAt: input.now,
        ...(newTerms ? NO_FROZEN_TERMS : {}),
        ...(restart
          ? {
              attempt: { increment: 1 },
              featureUsageId: null,
              creditRequestId: null,
              chargedMicroUsd: 0n,
              budgetMicroUsd: null,
              budgetMarginBps: null,
              refundedMicroUsd: null,
              settledAt: null,
            }
          : {}),
      },
    });
    return moved.count === 1;
  }

  /** A PENDING claim whose owner crashed, given up by a RELEASE; true for the one caller that moved it. */
  async abandonStale(row: DeepResearchAdmissionRow, now: Date): Promise<boolean> {
    const moved = await this.prisma.deepResearchAdmission.updateMany({
      where: {
        id: row.id,
        state: DeepResearchAdmissionState.PENDING,
        claimedAt: row.claimedAt,
        attempt: row.attempt,
      },
      data: { state: DeepResearchAdmissionState.RELEASED, settledAt: now },
    });
    return moved.count === 1;
  }

  /**
   * The quote the user was shown: nothing is held, the row only remembers the price. Fenced on the claim
   * (attempt and claimedAt): false when the claim was taken over or abandoned meanwhile.
   */
  async markQuoted(row: DeepResearchAdmissionRow, priceMicroUsd: bigint): Promise<boolean> {
    const moved = await this.prisma.deepResearchAdmission.updateMany({
      where: this.ownedClaim(row),
      data: {
        state: DeepResearchAdmissionState.QUOTED,
        billing: chargedBillingOf(row),
        priceMicroUsd,
      },
    });
    return moved.count === 1;
  }

  /** PENDING to ACTIVE, fenced on the claim; false when this owner no longer owns it (it must undo what it held). */
  async markActive(
    row: DeepResearchAdmissionRow,
    data: {
      billing: DeepResearchAdmissionBilling;
      featureUsageId?: string | null;
      creditRequestId?: string | null;
      chargedMicroUsd?: bigint;
      budgetMicroUsd?: bigint;
      budgetMarginBps?: number;
    },
  ): Promise<boolean> {
    const moved = await this.prisma.deepResearchAdmission.updateMany({
      where: this.ownedClaim(row),
      data: {
        state: DeepResearchAdmissionState.ACTIVE,
        billing: data.billing,
        featureUsageId: data.featureUsageId ?? null,
        creditRequestId: data.creditRequestId ?? null,
        chargedMicroUsd: data.chargedMicroUsd ?? 0n,
        budgetMicroUsd: data.budgetMicroUsd ?? null,
        budgetMarginBps: data.budgetMarginBps ?? null,
      },
    });
    return moved.count === 1;
  }

  /** Drops a claim that decided to hold nothing (a refusal). Fenced; never touches an ACTIVE row. */
  async dropClaim(row: DeepResearchAdmissionRow): Promise<void> {
    await this.prisma.deepResearchAdmission.deleteMany({ where: this.ownedClaim(row) });
  }

  private ownedClaim(row: DeepResearchAdmissionRow): {
    id: string;
    state: typeof DeepResearchAdmissionState.PENDING;
    attempt: number;
    claimedAt: Date;
  } {
    return {
      id: row.id,
      state: DeepResearchAdmissionState.PENDING,
      attempt: row.attempt,
      claimedAt: row.claimedAt,
    };
  }

  /** ACTIVE to CONSUMED or RELEASED; true for the one caller that moved it. */
  async settle(
    id: string,
    to: typeof DeepResearchAdmissionState.CONSUMED | typeof DeepResearchAdmissionState.RELEASED,
    now: Date,
  ): Promise<boolean> {
    const moved = await this.prisma.deepResearchAdmission.updateMany({
      where: { id, state: DeepResearchAdmissionState.ACTIVE },
      data: { state: to, settledAt: now },
    });
    return moved.count === 1;
  }

  /**
   * ACTIVE to CONSUMED for a bought budget, with what the job keeps stored in the same transaction; true for the one
   * caller that moved it. A top-up only joins an ACTIVE row it has locked, so the ones read here are final.
   */
  async settleBudget(
    row: DeepResearchAdmissionRow,
    now: Date,
    keepOf: (toppedUpMicroUsd: bigint) => bigint,
  ): Promise<boolean> {
    return this.prisma.$transaction(async (tx) => {
      const moved = await tx.deepResearchAdmission.updateMany({
        where: { id: row.id, state: DeepResearchAdmissionState.ACTIVE },
        data: { state: DeepResearchAdmissionState.CONSUMED, settledAt: now },
      });
      if (moved.count === 0) return false;
      const { _sum } = await tx.deepResearchBudgetExtension.aggregate({
        where: {
          admissionId: row.id,
          attempt: row.attempt,
          state: DeepResearchExtensionState.APPLIED,
        },
        _sum: { addMicroUsd: true },
      });
      await tx.deepResearchAdmission.update({
        where: { id: row.id },
        data: { keepMicroUsd: keepOf(_sum.addMicroUsd ?? 0n) },
      });
      return true;
    });
  }

  /** The top-ups of this attempt that took money or still may; a refused one gave its own charge back. */
  async findTopUps(row: DeepResearchAdmissionRow): Promise<DeepResearchTopUp[]> {
    return this.prisma.deepResearchBudgetExtension.findMany({
      where: {
        admissionId: row.id,
        attempt: row.attempt,
        state: { not: DeepResearchExtensionState.REFUSED },
      },
      select: { state: true, addMicroUsd: true, creditRequestId: true },
      orderBy: { sequence: 'asc' },
    });
  }

  async recordRefund(id: string, refundedMicroUsd: bigint): Promise<void> {
    await this.prisma.deepResearchAdmission.updateMany({
      where: { id, refundedMicroUsd: null },
      data: { refundedMicroUsd },
    });
  }

  /** Jobs of this month of one billing kind that are admitted and not given back. */
  async countMonth(
    userId: string,
    periodKey: string,
    billing: DeepResearchAdmissionBilling,
  ): Promise<number> {
    return this.prisma.deepResearchAdmission.count({
      where: {
        userId,
        periodKey,
        billing,
        state: { in: [DeepResearchAdmissionState.ACTIVE, DeepResearchAdmissionState.CONSUMED] },
      },
    });
  }
}
