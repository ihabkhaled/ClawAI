import { Injectable } from '@nestjs/common';

import { type LiveOwedCharge, LiveOwedOutcome, type Prisma } from '../../../generated/prisma';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import type { LiveOwedChargeInput, LiveTx } from '../types/live-billing.types';

/** `live_owed_charges`: delivered usage that is not confirmed collected yet. */
@Injectable()
export class LiveOwedChargeRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** Written in the caller's transaction, with the ledger row or session advance it belongs to. */
  async add(tx: LiveTx, input: LiveOwedChargeInput): Promise<void> {
    await tx.liveOwedCharge.create({ data: input });
  }

  /** Open rows due for an attempt, young enough to still be collected. */
  findDue(now: Date, createdAfter: Date, take: number): Promise<LiveOwedCharge[]> {
    return this.prisma.liveOwedCharge.findMany({
      where: { settledAt: null, nextAttemptAt: { lte: now }, createdAt: { gt: createdAfter } },
      orderBy: { nextAttemptAt: 'asc' },
      take,
    });
  }

  /** Books one attempt and its next retry time. One caller wins, across replicas. */
  async claim(row: LiveOwedCharge, retryAt: Date): Promise<boolean> {
    const claimed = await this.prisma.liveOwedCharge.updateMany({
      where: { chargeKey: row.chargeKey, settledAt: null, nextAttemptAt: row.nextAttemptAt },
      data: { nextAttemptAt: retryAt, attempts: { increment: 1 } },
    });
    return claimed.count === 1;
  }

  /** Decides the price of an unpriced row, once. False when it already has one. */
  async price(tx: LiveTx, chargeKey: string, microUsd: bigint): Promise<boolean> {
    const priced = await tx.liveOwedCharge.updateMany({
      where: { chargeKey, microUsd: null, settledAt: null },
      data: { microUsd },
    });
    return priced.count === 1;
  }

  /** False when the row ended meanwhile (collected, waived or forgiven): the hold is not for it. */
  attachHold(chargeKey: string, reservationId: string): Promise<boolean> {
    return this.update(chargeKey, { reservationId, releasedSeenAt: null });
  }

  /** The hold is gone and nothing was taken: the next attempt takes a new one. */
  async dropHold(chargeKey: string, nextAttemptAt: Date): Promise<void> {
    await this.update(chargeKey, { reservationId: null, releasedSeenAt: null, nextAttemptAt });
  }

  async seenReleased(chargeKey: string, releasedSeenAt: Date, nextAttemptAt: Date): Promise<void> {
    await this.update(chargeKey, { releasedSeenAt, nextAttemptAt });
  }

  async postpone(chargeKey: string, nextAttemptAt: Date): Promise<void> {
    await this.update(chargeKey, { nextAttemptAt });
  }

  /** Ends the row, once. */
  async settle(chargeKey: string, outcome: LiveOwedOutcome): Promise<void> {
    await this.update(chargeKey, { settledAt: new Date(), outcome });
  }

  /**
   * Ends every open row created at or before `createdUpTo`, uncollected, for good: every other write
   * here needs an open row. The rows stay as the audit record. Returns how many.
   */
  async forgive(createdUpTo: Date, forgivenAt: Date): Promise<number> {
    const forgiven = await this.prisma.liveOwedCharge.updateMany({
      where: { settledAt: null, createdAt: { lte: createdUpTo } },
      data: { settledAt: forgivenAt, outcome: LiveOwedOutcome.FORGIVEN },
    });
    return forgiven.count;
  }

  /** Changes an open row. False when it has already ended. */
  private async update(
    chargeKey: string,
    data: Prisma.LiveOwedChargeUpdateManyMutationInput,
  ): Promise<boolean> {
    const updated = await this.prisma.liveOwedCharge.updateMany({
      where: { chargeKey, settledAt: null },
      data,
    });
    return updated.count === 1;
  }
}
