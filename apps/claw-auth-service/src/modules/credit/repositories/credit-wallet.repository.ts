import { and, or } from '@prisma/orm-postgres/orm-client';
import { isUniqueViolation, requireRow } from '@claw/shared-utilities';
import { Injectable, Logger } from '@nestjs/common';

import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import {
  type CreditLedgerEntry,
  CreditLedgerKind,
  type UserCreditWallet,
} from '../../../generated/prisma';
import { type PrismaSession } from '../../../generated/prisma/client';
import {
  type CreditMovementStep,
  type CreditStateGate,
  type CreditWalletDelta,
  type CreditWalletUpdate,
  type Int8Expression,
} from '../types/credit.types';
import { availableMicroUsd } from '../utilities/credit-bucket.utility';

/**
 * The wallet's data access, including the transactional pairing that makes the
 * ledger trustworthy.
 *
 * Every balance mutation goes through {@link applyMovements}: the wallet update
 * and its ledger row are written in ONE `$transaction`, so there is no window
 * in which a balance has moved and no row explains why. A partial write here is
 * not a glitch — it is a balance that no longer sums to its ledger, which is
 * the one property the whole feature rests on.
 *
 * Repositories never throw. A caller that needs a wallet to exist calls
 * {@link ensure} first, and reads the `null` this class returns rather than
 * being handed an exception to interpret.
 */
@Injectable()
export class CreditWalletRepository {
  private readonly logger = new Logger(CreditWalletRepository.name);

  constructor(private readonly prisma: PrismaService) {}

  async findByUserId(userId: string): Promise<UserCreditWallet | null> {
    this.logger.debug(`findByUserId: user=${userId}`);
    return this.prisma.orm.public.UserCreditWallet.where({ userId }).first();
  }

  /**
   * Creates the wallet if it is missing, otherwise returns the existing row.
   *
   * `upsert` with an empty `update` rather than find-then-create: two concurrent
   * first requests from the same user would both see "no wallet" and both
   * insert, and the unique index would turn one of them into a 500 on the money
   * path. An empty update makes the second one a harmless no-op.
   */
  async ensure(params: {
    userId: string;
    periodKey: string;
    grantResetsAt: Date;
  }): Promise<UserCreditWallet> {
    this.logger.debug(`ensure: user=${params.userId} period=${params.periodKey}`);
    try {
      return await this.prisma.orm.public.UserCreditWallet.upsert({
        create: {
          userId: params.userId,
          periodKey: params.periodKey,
          grantResetsAt: params.grantResetsAt,
        },
        update: {},
        conflictOn: ['userId'],
      });
    } catch (error) {
      // Two first calls can both try the insert and the loser gets a unique violation. The winner's
      // row exists by then, so read it. No amount changes.
      const winner = isUniqueViolation(error)
        ? await this.prisma.orm.public.UserCreditWallet.where({ userId: params.userId }).first()
        : null;
      return winner ?? Promise.reject(error);
    }
  }

  /**
   * A sequence of balance movements and their ledger rows, atomically.
   *
   * Every mutation on this table goes through here, and both halves of each
   * step land in ONE transaction — there is no window in which a balance has
   * moved and no row explains why. A partial write is not a glitch; it is a
   * balance that no longer sums to its ledger, which is the one property the
   * whole feature rests on.
   *
   * `balanceAfterMicroUsd` is taken from the row the UPDATE returns rather than
   * computed from a pre-read wallet, so the running balance stays exact even
   * when two requests settle at the same instant.
   *
   * Wallet columns move by RELATIVE `increment`, never by an absolute value, so
   * concurrent settlements cannot overwrite each other with a stale read —
   * which is also why the model has no `version` column to fight over.
   *
   * Takes a sequence rather than a single step because the period roll must
   * sweep the unused grant AND credit the new one as one event: a crash between
   * them would either bank an allowance meant to expire or take one away
   * without replacing it.
   *
   * An optional `gate` runs FIRST, inside the same transaction: a hold's state change (RESERVED to FINALIZED or
   * RELEASED). When it reports 0 rows nothing is written and `null` comes back; when a later step fails the
   * database rolls the state change back with it. So a hold is never marked settled with its money still held,
   * and never marked released without the ledger row that says why.
   */
  async applyMovements(
    walletId: string,
    steps: readonly CreditMovementStep[],
    gate?: CreditStateGate,
  ): Promise<UserCreditWallet | null> {
    this.logger.debug(`applyMovements: wallet=${walletId} steps=${String(steps.length)}`);
    return this.prisma.transaction(async (tx) => {
      if (gate !== undefined && (await gate(tx)) === 0) {
        return null;
      }
      // `null` only survives an EMPTY sequence, which is a caller bug rather
      // than a runtime condition. Returning it beats throwing from a repository.
      let current: UserCreditWallet | null = null;
      for (const step of steps) {
        current = requireRow(
          await this.moveWallet(tx, walletId, step.walletUpdate),
          'UserCreditWallet',
        );
        const applied = current;
        await tx.orm.public.CreditLedgerEntry.create({
          ...step.ledger,
          balanceAfterMicroUsd: availableMicroUsd(
            applied.grantMicroUsd,
            applied.purchasedMicroUsd,
            applied.reservedMicroUsd,
          ),
        });
      }
      return current;
    });
  }

  /**
   * One movement as one UPDATE, the balances moved in SQL from their stored values. A step that moves
   * nothing only reads the row.
   */
  private moveWallet(
    tx: PrismaSession,
    walletId: string,
    update: CreditWalletUpdate,
  ): Promise<UserCreditWallet | null> {
    const wallet = tx.orm.public.UserCreditWallet.where({ id: walletId });
    if (Object.keys(update).length === 0) {
      return wallet.first();
    }
    const {
      grantMicroUsd,
      purchasedMicroUsd,
      reservedMicroUsd,
      lifetimeGrantedMicroUsd,
      lifetimePurchasedMicroUsd,
      lifetimeConsumedMicroUsd,
      ...absolute
    } = update;
    return wallet.updateFirst((row, { fns }) => {
      const moved = (column: typeof row.grantMicroUsd, delta: CreditWalletDelta): Int8Expression =>
        'increment' in delta
          ? fns.add(column, delta.increment)
          : fns.subtract(column, delta.decrement);
      return {
        ...absolute,
        ...(grantMicroUsd && { grantMicroUsd: moved(row.grantMicroUsd, grantMicroUsd) }),
        ...(purchasedMicroUsd && {
          purchasedMicroUsd: moved(row.purchasedMicroUsd, purchasedMicroUsd),
        }),
        ...(reservedMicroUsd && {
          reservedMicroUsd: moved(row.reservedMicroUsd, reservedMicroUsd),
        }),
        ...(lifetimeGrantedMicroUsd && {
          lifetimeGrantedMicroUsd: moved(row.lifetimeGrantedMicroUsd, lifetimeGrantedMicroUsd),
        }),
        ...(lifetimePurchasedMicroUsd && {
          lifetimePurchasedMicroUsd: moved(
            row.lifetimePurchasedMicroUsd,
            lifetimePurchasedMicroUsd,
          ),
        }),
        ...(lifetimeConsumedMicroUsd && {
          lifetimeConsumedMicroUsd: moved(row.lifetimeConsumedMicroUsd, lifetimeConsumedMicroUsd),
        }),
      };
    });
  }

  /**
   * The gate of a period roll: locks the wallet row and counts it only while its grant is still the one the caller
   * decided on. Of two callers that read the same wallet, the second waits for the first and then matches no row, so
   * one decision grants once. Bought credit and holds are left out: they move by increments the roll never touches.
   */
  async lockForPeriodRoll(tx: PrismaSession, seen: UserCreditWallet): Promise<number> {
    this.logger.debug(`lockForPeriodRoll: wallet=${seen.id} period=${seen.periodKey}`);
    const count = await tx.orm.public.UserCreditWallet.where({
      id: seen.id,
      periodKey: seen.periodKey,
      grantMicroUsd: seen.grantMicroUsd,
      periodGrantMicroUsd: seen.periodGrantMicroUsd,
      paidPeriodStartAt: seen.paidPeriodStartAt,
      lifetimeGrantedMicroUsd: seen.lifetimeGrantedMicroUsd,
    }).updateAndCount((wallet, { fns }) => ({
      grantMicroUsd: fns.add(wallet.grantMicroUsd, 0n),
    }));
    return count;
  }

  /**
   * Wallets whose stored period is before the current one (`YYYY-MM` sorts by time), so a server whose clock is behind
   * can never pull a wallet back into a finished month.
   *
   * Also the paid wallets whose next paid month is due, which begins on any day of the month.
   *
   * Driven by the stored period rather than by a reset timestamp so a renewal run
   * that was missed entirely — a node down over a month boundary — still
   * self-heals on the next tick instead of skipping the period forever.
   */
  async findStalePeriodWallets(
    currentPeriodKey: string,
    take: number,
    now: Date,
  ): Promise<UserCreditWallet[]> {
    this.logger.debug(`findStalePeriodWallets: period=${currentPeriodKey}`);
    return this.prisma.orm.public.UserCreditWallet.where((wallet) =>
      or(
        wallet.periodKey.lt(currentPeriodKey),
        and(wallet.paidPeriodStartAt.isNotNull(), wallet.grantResetsAt.lte(now)),
      ),
    )
      .orderBy((wallet) => wallet.updatedAt.asc())
      .limit(take)
      .all();
  }

  /** Puts a wallet with nothing to do (grace days) at the back of the renewal queue. */
  async touch(walletId: string): Promise<void> {
    await this.prisma.orm.public.UserCreditWallet.where({ id: walletId }).updateAndCount({
      updatedAt: new Date(),
    });
  }

  /**
   * The plan credit used since an instant, net of what was given back. Read from the ledger, so it survives a
   * plan change, a lapse and a restore that rewrote the wallet in between.
   */
  async sumGrantSpentSince(userId: string, since: Date): Promise<bigint> {
    const result = await this.prisma.orm.public.CreditLedgerEntry.where({ userId })
      .where((entry) =>
        and(
          entry.occurredAt.gte(since),
          entry.kind.notIn([CreditLedgerKind.PLAN_GRANT, CreditLedgerKind.GRANT_EXPIRY]),
        ),
      )
      .aggregate((agg) => ({ sumGrantDeltaMicroUsd: agg.sumBigInt('grantDeltaMicroUsd') }));
    const spent = -(result.sumGrantDeltaMicroUsd ?? 0n);
    return spent > 0n ? spent : 0n;
  }

  /**
   * The audit query behind "the wallet equals the sum of its ledger".
   *
   * Returns the ledger totals, not the wallet's own columns, so a caller can
   * compare the two and detect drift instead of reading the same number twice.
   */
  async sumLedgerDeltas(userId: string): Promise<{
    grantMicroUsd: bigint;
    purchasedMicroUsd: bigint;
    amountMicroUsd: bigint;
  }> {
    const result = await this.prisma.orm.public.CreditLedgerEntry.where({ userId }).aggregate(
      (agg) => ({
        sumGrantDeltaMicroUsd: agg.sumBigInt('grantDeltaMicroUsd'),
        sumPurchasedDeltaMicroUsd: agg.sumBigInt('purchasedDeltaMicroUsd'),
        sumAmountMicroUsd: agg.sumBigInt('amountMicroUsd'),
      }),
    );
    return {
      grantMicroUsd: result.sumGrantDeltaMicroUsd ?? 0n,
      purchasedMicroUsd: result.sumPurchasedDeltaMicroUsd ?? 0n,
      amountMicroUsd: result.sumAmountMicroUsd ?? 0n,
    };
  }

  async findLedgerEntryBySourceEventId(sourceEventId: string): Promise<CreditLedgerEntry | null> {
    this.logger.debug('findLedgerEntryBySourceEventId: checking top-up idempotency');
    return this.prisma.orm.public.CreditLedgerEntry.where({ sourceEventId }).first();
  }
}
