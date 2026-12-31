import { and, optionalFilters } from '@prisma/orm-postgres/orm-client';
import { requireRow } from '@claw/shared-utilities';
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
    return this.prisma.orm.public.CreditLateSettle.where({ reservationId }).first();
  }

  /** Creates the row, or returns the one an earlier try made. */
  async openOrFind(params: {
    reservationId: string;
    userId: string;
    actualMicroUsd: bigint;
  }): Promise<CreditLateSettleRow> {
    // The row is unique per reservation: a second try inserts nothing and reads the first row.
    await this.prisma.orm.public.CreditLateSettle.createAndCount(
      [
        {
          reservationId: params.reservationId,
          userId: params.userId,
          actualMicroUsd: params.actualMicroUsd,
        },
      ],
      { onConflict: 'skip' },
    );
    return this.prisma.orm.public.CreditLateSettle.where({ reservationId: params.reservationId })
      .first()
      .then((row) => requireRow(row, 'CreditLateSettle'));
  }

  async markTried(id: string, lastErrorCode: string | null): Promise<void> {
    requireRow(
      await this.prisma.orm.public.CreditLateSettle.where({ id }).updateFirst(
        (settle, { fns }) => ({
          attempts: fns.add(settle.attempts, 1),
          lastErrorCode,
        }),
      ),
      'CreditLateSettle',
    );
  }

  async markDone(params: {
    id: string;
    state: CreditLateSettleState;
    chargedMicroUsd: bigint;
    shortfallMicroUsd: bigint;
  }): Promise<void> {
    requireRow(
      await this.prisma.orm.public.CreditLateSettle.where({ id: params.id }).updateFirst(
        (settle, { fns }) => ({
          state: params.state,
          chargedMicroUsd: params.chargedMicroUsd,
          shortfallMicroUsd: params.shortfallMicroUsd,
          attempts: fns.add(settle.attempts, 1),
          lastErrorCode: null,
          bookedAt: new Date(),
        }),
      ),
      'CreditLateSettle',
    );
  }

  async findByState(
    state: CreditLateSettleState | undefined,
    take: number,
  ): Promise<CreditLateSettleRow[]> {
    return this.prisma.orm.public.CreditLateSettle.with(optionalFilters({ state }))
      .orderBy((settle) => settle.createdAt.asc())
      .limit(take)
      .all();
  }

  async findUnfinished(olderThan: Date, take: number): Promise<CreditLateSettleRow[]> {
    return this.prisma.orm.public.CreditLateSettle.where({ state: 'PENDING' })
      .where((settle) => settle.createdAt.lt(olderThan))
      .orderBy((settle) => settle.createdAt.asc())
      .limit(take)
      .all();
  }

  /**
   * Takes the amount from the two buckets and writes its CONSUMPTION row, atomically. The wallet
   * update only matches while both buckets still hold what was read, so a balance can never go
   * below zero because another request spent in between.
   */
  async book(booking: CreditLateSettleBooking): Promise<CreditLateSettleBookingResult> {
    const total = booking.grantMicroUsd + booking.purchasedMicroUsd;
    return this.prisma.transaction(async (tx) => {
      const already = await tx.orm.public.CreditLedgerEntry.where({
        sourceEventId: booking.sourceEventId,
      })
        .select('id')
        .first();
      if (already !== null) {
        return { status: 'DUPLICATE' } as const;
      }
      const moved = await tx.orm.public.UserCreditWallet.where({ id: booking.walletId })
        .where((wallet) =>
          and(
            wallet.grantMicroUsd.gte(booking.grantMicroUsd),
            wallet.purchasedMicroUsd.gte(booking.purchasedMicroUsd),
          ),
        )
        .updateAndCount((wallet, { fns }) => ({
          grantMicroUsd: fns.subtract(wallet.grantMicroUsd, booking.grantMicroUsd),
          purchasedMicroUsd: fns.subtract(wallet.purchasedMicroUsd, booking.purchasedMicroUsd),
          lifetimeConsumedMicroUsd: fns.add(wallet.lifetimeConsumedMicroUsd, total),
        }));
      if (moved === 0) {
        return { status: 'CONTENDED' } as const;
      }
      const wallet = requireRow(
        await tx.orm.public.UserCreditWallet.where({ id: booking.walletId }).first(),
        'UserCreditWallet',
      );
      const available = availableMicroUsd(
        wallet.grantMicroUsd,
        wallet.purchasedMicroUsd,
        wallet.reservedMicroUsd,
      );
      // A racing twin may have written the ledger row between the check and now: its unique key makes
      // this insert a no-op, and the wallet move above is then put back in the same transaction.
      const written = await tx.orm.public.CreditLedgerEntry.createAndCount(
        [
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
        { onConflict: 'skip' },
      );
      if (written === 0) {
        requireRow(
          await tx.orm.public.UserCreditWallet.where({ id: booking.walletId }).updateFirst(
            (held, { fns }) => ({
              grantMicroUsd: fns.add(held.grantMicroUsd, booking.grantMicroUsd),
              purchasedMicroUsd: fns.add(held.purchasedMicroUsd, booking.purchasedMicroUsd),
              lifetimeConsumedMicroUsd: fns.subtract(held.lifetimeConsumedMicroUsd, total),
            }),
          ),
          'UserCreditWallet',
        );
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
