import { Injectable } from '@nestjs/common';
import { type DeepResearchJobSize } from '@claw/shared-types';

import {
  DeepResearchAdmissionBilling,
  DeepResearchAdmissionState,
  DeepResearchExtensionState,
  Prisma,
} from '../../../generated/prisma';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { utcDayStart } from '../../admin-statistics/utilities/usage-range.utility';
import { DEEP_RESEARCH_NO_FROZEN_TERMS as NO_FROZEN_TERMS } from '../constants/deep-research-price-policy.constants';
import { DeepResearchWalletActivation } from '../enums/deep-research-start-policy.enum';
import {
  type DeepResearchAdmissionRow,
  type DeepResearchTopUp,
} from '../types/deep-research-allowance.types';
import {
  type DeepResearchStoredLine,
  type DeepResearchWalletEnd,
  type DeepResearchWalletStart,
} from '../types/deep-research-wallet.types';
import { chargedBillingOf } from '../utilities/deep-research-decision.utility';
import { toppedUpToday } from '../utilities/deep-research-extension.utility';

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

  /**
   * PENDING to ACTIVE for a wallet job, with its frozen terms and its price lines in one transaction. The daily limit
   * is counted again under a per-user lock, so two starts at the same moment cannot both fit under it.
   */
  async activateWallet(
    row: DeepResearchAdmissionRow,
    data: { creditRequestId: string; chargedMicroUsd: bigint; start: DeepResearchWalletStart },
    now: Date,
  ): Promise<DeepResearchWalletActivation> {
    const { start, ...charge } = data;
    return this.prisma.$transaction(async (tx) => {
      await this.lockDay(tx, row.userId);
      const today = await this.chargedToday(tx, row.userId, row.periodKey, now);
      if (today + charge.chargedMicroUsd > start.dailyChargeCapMicroUsd) {
        return DeepResearchWalletActivation.OVER_DAILY_LIMIT;
      }
      const moved = await tx.deepResearchAdmission.updateMany({
        where: this.ownedClaim(row),
        data: {
          state: DeepResearchAdmissionState.ACTIVE,
          billing: DeepResearchAdmissionBilling.WALLET,
          priceMicroUsd: start.terms.budgetMicroUsd,
          ...charge,
          ...start.terms,
        },
      });
      if (moved.count === 0) return DeepResearchWalletActivation.LOST;
      await tx.deepResearchAdmissionLine.createMany({
        data: start.lines.map((line) => ({ admissionId: row.id, attempt: row.attempt, ...line })),
      });
      return DeepResearchWalletActivation.ACTIVE;
    });
  }

  /** One start or top-up of a user at a time counts the day, until its transaction ends. */
  async lockDay(tx: Prisma.TransactionClient, userId: string): Promise<void> {
    await tx.$executeRaw(
      Prisma.sql`SELECT pg_advisory_xact_lock(hashtextextended(${`deep-research-day:${userId}`}, 0))`,
    );
  }

  /** What wallet jobs took from the user on this UTC day and did not give back, top-ups included. */
  /** Top-ups that already joined this attempt of the job. */
  async appliedTopUpCount(row: { id: string; attempt: number }): Promise<number> {
    return this.prisma.deepResearchBudgetExtension.count({
      where: {
        admissionId: row.id,
        attempt: row.attempt,
        state: DeepResearchExtensionState.APPLIED,
      },
    });
  }

  async walletChargedToday(userId: string, periodKey: string, now: Date): Promise<bigint> {
    return this.chargedToday(this.prisma, userId, periodKey, now);
  }

  /**
   * A top-up counts on its own day, whenever its job started, and from the moment it is PENDING. The last credit added
   * is the first returned, so a refund of an earlier day's job comes off today's top-ups.
   */
  async chargedToday(
    db: Prisma.TransactionClient,
    userId: string,
    periodKey: string,
    now: Date,
  ): Promise<bigint> {
    const dayStart = utcDayStart(now);
    const charges = await db.deepResearchAdmission.aggregate({
      where: {
        userId,
        periodKey,
        billing: DeepResearchAdmissionBilling.WALLET,
        state: { in: [DeepResearchAdmissionState.ACTIVE, DeepResearchAdmissionState.CONSUMED] },
        claimedAt: { gte: dayStart },
      },
      _sum: { chargedMicroUsd: true, refundedMicroUsd: true },
    });
    const topUps = await db.deepResearchBudgetExtension.findMany({
      where: {
        state: { not: DeepResearchExtensionState.REFUSED },
        createdAt: { gte: dayStart },
        admission: {
          userId,
          billing: DeepResearchAdmissionBilling.WALLET,
          state: { in: [DeepResearchAdmissionState.ACTIVE, DeepResearchAdmissionState.CONSUMED] },
        },
      },
      select: {
        attempt: true,
        addMicroUsd: true,
        admission: {
          select: { id: true, attempt: true, claimedAt: true, refundedMicroUsd: true },
        },
      },
    });
    return (
      (charges._sum.chargedMicroUsd ?? 0n) +
      toppedUpToday(topUps, dayStart) -
      (charges._sum.refundedMicroUsd ?? 0n)
    );
  }

  /** The price lines of this attempt and what its applied top-ups added. */
  async findPriceLines(
    row: DeepResearchAdmissionRow,
    db: Prisma.TransactionClient = this.prisma,
  ): Promise<{ lines: DeepResearchStoredLine[]; toppedUpMicroUsd: bigint }> {
    const attempt = { admissionId: row.id, attempt: row.attempt };
    const lines = await db.deepResearchAdmissionLine.findMany({
      where: attempt,
      select: {
        lineKey: true,
        priceMicroUsd: true,
        plannedUnits: true,
        usedMicroUsd: true,
        doneUnits: true,
        chargedMicroUsd: true,
      },
      orderBy: { lineKey: 'asc' },
    });
    return { lines, toppedUpMicroUsd: await this.toppedUp(db, row) };
  }

  /**
   * ACTIVE to CONSUMED for a wallet job, with what it keeps, why, and what each line came to in the same transaction;
   * true for the one caller that moved it. `endOf` throws when the facts do not add up, and nothing is stored.
   */
  async settleWallet(
    row: DeepResearchAdmissionRow,
    now: Date,
    endOf: (lines: DeepResearchStoredLine[], toppedUpMicroUsd: bigint) => DeepResearchWalletEnd,
  ): Promise<boolean> {
    return this.prisma.$transaction(async (tx) => {
      const moved = await tx.deepResearchAdmission.updateMany({
        where: { id: row.id, state: DeepResearchAdmissionState.ACTIVE, attempt: row.attempt },
        data: { state: DeepResearchAdmissionState.CONSUMED, settledAt: now },
      });
      if (moved.count === 0) return false;
      const stored = await this.findPriceLines(row, tx);
      const end = endOf(stored.lines, stored.toppedUpMicroUsd);
      await tx.deepResearchAdmission.update({
        where: { id: row.id },
        data: {
          keepMicroUsd: end.keepMicroUsd,
          settleReason: end.settleReason,
          cancelledAt: end.cancelledAt,
        },
      });
      for (const { lineKey, ...result } of end.lines) {
        await tx.deepResearchAdmissionLine.update({
          where: {
            admissionId_attempt_lineKey: { admissionId: row.id, attempt: row.attempt, lineKey },
          },
          data: result,
        });
      }
      return true;
    });
  }

  private async toppedUp(
    db: Prisma.TransactionClient,
    row: DeepResearchAdmissionRow,
  ): Promise<bigint> {
    const { _sum } = await db.deepResearchBudgetExtension.aggregate({
      where: {
        admissionId: row.id,
        attempt: row.attempt,
        state: DeepResearchExtensionState.APPLIED,
      },
      _sum: { addMicroUsd: true },
    });
    return _sum.addMicroUsd ?? 0n;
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
      const toppedUp = await this.toppedUp(tx, row);
      await tx.deepResearchAdmission.update({
        where: { id: row.id },
        data: { keepMicroUsd: keepOf(toppedUp) },
      });
      return true;
    });
  }

  /** Every top-up of the admission, of earlier attempts too, whatever became of it. */
  async findTopUps(row: DeepResearchAdmissionRow): Promise<DeepResearchTopUp[]> {
    return this.prisma.deepResearchBudgetExtension.findMany({
      where: { admissionId: row.id },
      select: {
        id: true,
        admissionId: true,
        attempt: true,
        state: true,
        addMicroUsd: true,
        creditRequestId: true,
        createdAt: true,
      },
      orderBy: [{ attempt: 'asc' }, { sequence: 'asc' }],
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
