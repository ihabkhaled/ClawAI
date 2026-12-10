import { Injectable } from '@nestjs/common';

import { type LiveOwedCharge, type LiveOwedOutcome, type Prisma } from '../../../generated/prisma';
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

  findDue(now: Date, take: number): Promise<LiveOwedCharge[]> {
    return this.prisma.liveOwedCharge.findMany({
      where: { settledAt: null, nextAttemptAt: { lte: now } },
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

  async attachHold(chargeKey: string, reservationId: string): Promise<void> {
    await this.update(chargeKey, { reservationId, releasedSeenAt: null });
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

  private async update(
    chargeKey: string,
    data: Prisma.LiveOwedChargeUpdateManyMutationInput,
  ): Promise<void> {
    await this.prisma.liveOwedCharge.updateMany({ where: { chargeKey, settledAt: null }, data });
  }
}
