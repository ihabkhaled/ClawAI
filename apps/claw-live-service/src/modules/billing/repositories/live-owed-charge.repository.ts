import { and } from '@prisma/orm-postgres/orm-client';
import { Injectable } from '@nestjs/common';

import {
  type LiveOwedCharge,
  type LiveOwedChargeUpdateInput,
  LiveOwedOutcome,
} from '../../../generated/prisma';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import type { LiveOwedChargeInput, LiveTx } from '../types/live-billing.types';

/** `live_owed_charges`: delivered usage that is not confirmed collected yet. */
@Injectable()
export class LiveOwedChargeRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** Written in the caller's transaction, with the ledger row or session advance it belongs to. */
  async add(tx: LiveTx, input: LiveOwedChargeInput): Promise<void> {
    await tx.orm.public.LiveOwedCharge.create(input);
  }

  /** Open rows due for an attempt, young enough to still be collected. */
  async findDue(now: Date, createdAfter: Date, take: number): Promise<LiveOwedCharge[]> {
    return this.prisma.orm.public.LiveOwedCharge.where({ settledAt: null })
      .where((charge) => and(charge.nextAttemptAt.lte(now), charge.createdAt.gt(createdAfter)))
      .orderBy((charge) => charge.nextAttemptAt.asc())
      .limit(take)
      .all();
  }

  /** Books one attempt and its next retry time. One caller wins, across replicas. */
  async claim(row: LiveOwedCharge, retryAt: Date): Promise<boolean> {
    const claimed = await this.prisma.orm.public.LiveOwedCharge.where({
      chargeKey: row.chargeKey,
      settledAt: null,
      nextAttemptAt: row.nextAttemptAt,
    }).updateAndCount((charge, { fns }) => ({
      nextAttemptAt: retryAt,
      attempts: fns.add(charge.attempts, 1),
    }));
    return claimed === 1;
  }

  /** Decides the price of an unpriced row, once. False when it already has one. */
  async price(tx: LiveTx, chargeKey: string, microUsd: bigint): Promise<boolean> {
    const priced = await tx.orm.public.LiveOwedCharge.where({
      chargeKey,
      microUsd: null,
      settledAt: null,
    }).updateAndCount({ microUsd });
    return priced === 1;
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
    const forgiven = await this.prisma.orm.public.LiveOwedCharge.where({ settledAt: null })
      .where((charge) => charge.createdAt.lte(createdUpTo))
      .updateAndCount({ settledAt: forgivenAt, outcome: LiveOwedOutcome.FORGIVEN });
    return forgiven;
  }

  /** Changes an open row. False when it has already ended. */
  private async update(chargeKey: string, data: LiveOwedChargeUpdateInput): Promise<boolean> {
    const updated = await this.prisma.orm.public.LiveOwedCharge.where({
      chargeKey,
      settledAt: null,
    }).updateAndCount(data);
    return updated === 1;
  }
}
