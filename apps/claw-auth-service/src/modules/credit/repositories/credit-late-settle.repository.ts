import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { CreditLedgerKind } from '../../../generated/prisma';
import { type CreditLateSettleState } from '../enums/credit-late-settle-state.enum';
import {
  type CreditLateSettleBooking,
  type CreditLateSettleBookingResult,
  type CreditLateSettleRow,
} from '../types/credit-late-settle.types';
import { availableMicroUsd } from '../utilities/credit-bucket.utility';

/**
 * The outbox of settles that came after the sweeper gave their hold back, and the one write that
 * books them. The wallet move and its ledger row share one transaction; the ledger's unique key
 * makes a second try of the same settle move nothing.
 */
@Injectable()
export class CreditLateSettleRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findByReservationId(reservationId: string): Promise<CreditLateSettleRow | null> {
    return this.prisma.creditLateSettle.findUnique({ where: { reservationId } });
  }

  /** Creates the row, or returns the one an earlier try made. */
  async openOrFind(params: {
    reservationId: string;
    userId: string;
    actualMicroUsd: bigint;
  }): Promise<CreditLateSettleRow> {
    // The row is unique per reservation: a second try inserts nothing and reads the first row.
    await this.prisma.creditLateSettle.createMany({
      data: [
        {
          reservationId: params.reservationId,
          userId: params.userId,
          actualMicroUsd: params.actualMicroUsd,
        },
      ],
      skipDuplicates: true,
    });
    return this.prisma.creditLateSettle.findUniqueOrThrow({
      where: { reservationId: params.reservationId },
    });
  }

  async markTried(id: string, lastErrorCode: string | null): Promise<void> {
    await this.prisma.creditLateSettle.update({
      where: { id },
      data: { attempts: { increment: 1 }, lastErrorCode },
    });
  }

  async markDone(params: {
    id: string;
    state: CreditLateSettleState;
    chargedMicroUsd: bigint;
    shortfallMicroUsd: bigint;
  }): Promise<void> {
    await this.prisma.creditLateSettle.update({
      where: { id: params.id },
      data: {
        state: params.state,
        chargedMicroUsd: params.chargedMicroUsd,
        shortfallMicroUsd: params.shortfallMicroUsd,
        attempts: { increment: 1 },
        lastErrorCode: null,
        bookedAt: new Date(),
      },
    });
  }

  async findByState(
    state: CreditLateSettleState | undefined,
    take: number,
  ): Promise<CreditLateSettleRow[]> {
    return this.prisma.creditLateSettle.findMany({
      where: state === undefined ? {} : { state },
      orderBy: { createdAt: 'asc' },
      take,
    });
  }

  async findUnfinished(olderThan: Date, take: number): Promise<CreditLateSettleRow[]> {
    return this.prisma.creditLateSettle.findMany({
      where: { state: 'PENDING', createdAt: { lt: olderThan } },
      orderBy: { createdAt: 'asc' },
      take,
    });
  }

  /**
   * Takes the amount from the two buckets and writes its CONSUMPTION row, atomically. The wallet
   * update only matches while both buckets still hold what was read, so a balance can never go
   * below zero because another request spent in between.
   */
  async book(booking: CreditLateSettleBooking): Promise<CreditLateSettleBookingResult> {
    const total = booking.grantMicroUsd + booking.purchasedMicroUsd;
    return this.prisma.$transaction(async (tx) => {
      const already = await tx.creditLedgerEntry.findFirst({
        where: { sourceEventId: booking.sourceEventId },
        select: { id: true },
      });
      if (already !== null) {
        return { status: 'DUPLICATE' } as const;
      }
      const moved = await tx.userCreditWallet.updateMany({
        where: {
          id: booking.walletId,
          grantMicroUsd: { gte: booking.grantMicroUsd },
          purchasedMicroUsd: { gte: booking.purchasedMicroUsd },
        },
        data: {
          grantMicroUsd: { decrement: booking.grantMicroUsd },
          purchasedMicroUsd: { decrement: booking.purchasedMicroUsd },
          lifetimeConsumedMicroUsd: { increment: total },
        },
      });
      if (moved.count === 0) {
        return { status: 'CONTENDED' } as const;
      }
      const wallet = await tx.userCreditWallet.findUniqueOrThrow({
        where: { id: booking.walletId },
      });
      const available = availableMicroUsd(
        wallet.grantMicroUsd,
        wallet.purchasedMicroUsd,
        wallet.reservedMicroUsd,
      );
      // A racing twin may have written the ledger row between the check and now: its unique key makes
      // this insert a no-op, and the wallet move above is then put back in the same transaction.
      const written = await tx.creditLedgerEntry.createMany({
        data: [
          {
            userId: booking.userId,
            walletId: booking.walletId,
            kind: CreditLedgerKind.CONSUMPTION,
            amountMicroUsd: -total,
            grantDeltaMicroUsd: -booking.grantMicroUsd,
            purchasedDeltaMicroUsd: -booking.purchasedMicroUsd,
            balanceAfterMicroUsd: available,
            reservationId: booking.reservationId,
            provider: booking.provider,
            model: booking.model,
            surface: booking.surface,
            workflow: booking.workflow,
            sourceEventId: booking.sourceEventId,
            reason: booking.reason,
          },
        ],
        skipDuplicates: true,
      });
      if (written.count === 0) {
        await tx.userCreditWallet.update({
          where: { id: booking.walletId },
          data: {
            grantMicroUsd: { increment: booking.grantMicroUsd },
            purchasedMicroUsd: { increment: booking.purchasedMicroUsd },
            lifetimeConsumedMicroUsd: { decrement: total },
          },
        });
        return { status: 'DUPLICATE' } as const;
      }
      return {
        status: 'BOOKED',
        availableAfterMicroUsd: available,
        periodGrantMicroUsd: wallet.periodGrantMicroUsd,
      } as const;
    });
  }
}
