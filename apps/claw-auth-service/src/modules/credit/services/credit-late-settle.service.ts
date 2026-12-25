import { Injectable, Logger } from '@nestjs/common';

import {
  CreditLedgerKind,
  type UserCreditWallet,
  type WeightedUsageRecord,
  WeightedUsageState,
} from '../../../generated/prisma';
import { WeightedUsageRepository } from '../../quota/repositories/weighted-usage.repository';
import {
  CREDIT_LATE_SETTLE_CONTENTION_TRIES,
  CREDIT_LATE_SETTLE_PAGE_SIZE,
  CREDIT_LATE_SETTLE_REASON,
  CREDIT_LATE_SETTLE_SOURCE_PREFIX,
  RETRY_AFTER_CONTENTION,
} from '../constants/credit-late-settle.constants';
import { CREDIT_RELEASE_REASON_TIMEOUT } from '../constants/credit-release-reason.constants';
import { CREDIT_HOLD_OVERDRAWN_REASON } from '../constants/credit.constants';
import { CreditLateSettleState } from '../enums/credit-late-settle-state.enum';
import { CreditLateSettleRepository } from '../repositories/credit-late-settle.repository';
import { CreditLedgerRepository } from '../repositories/credit-ledger.repository';
import { type CreditSettlement } from '../types/credit.types';
import {
  type CreditLateSettleInput,
  type CreditLateSettleRow,
  type CreditLateSettleView,
} from '../types/credit-late-settle.types';
import { splitDebitAcrossBuckets } from '../utilities/credit-bucket.utility';
import { CreditWalletService } from './credit-wallet.service';

/**
 * Books a settle that arrives after the sweeper gave its hold back, so a long job is never free.
 *
 * Only a hold the sweeper released (reason TIMEOUT), or one undone as overdrawn that a retry of the same request had
 * already reused (reason OVERDRAWN), is booked this way: a hold given back because
 * the call failed or was cancelled stays given back. The charge is never more than the hold was,
 * and never more than the wallet holds; what the wallet could not cover is kept on the item, in
 * state SHORT, for the admin. Each reservation is booked once: the item row is unique per
 * reservation and the ledger row is unique per source key, so a repeated or concurrent settle
 * moves nothing.
 */
@Injectable()
export class CreditLateSettleService {
  private readonly logger = new Logger(CreditLateSettleService.name);

  constructor(
    private readonly outbox: CreditLateSettleRepository,
    private readonly usage: WeightedUsageRepository,
    private readonly ledger: CreditLedgerRepository,
    private readonly wallets: CreditWalletService,
  ) {}

  /** `null` when nothing was booked now: not a swept hold, or this settle was booked before. */
  async book(input: CreditLateSettleInput): Promise<CreditSettlement | null> {
    const record = await this.usage.findByReservationId(input.record.reservationId);
    if (
      record === null ||
      !record.isPayg ||
      record.isFreeAllowance ||
      record.state !== WeightedUsageState.RELEASED ||
      !(await this.wasSwept(record.reservationId))
    ) {
      return null;
    }
    const item = await this.outbox.openOrFind({
      reservationId: record.reservationId,
      userId: record.userId,
      actualMicroUsd: input.actualMicroUsd,
    });
    if (item.state !== CreditLateSettleState.PENDING) {
      return null;
    }
    if (input.vendorMicroUsd !== undefined) {
      // Kept before the money moves, so a crash after this point still leaves both figures on the row.
      await this.usage.recordLateSettleCost({
        reservationId: record.reservationId,
        actualCostMicroUsd: input.vendorMicroUsd,
        mediaMarginBps: input.marginBps ?? null,
        chargedMicroUsd: input.actualMicroUsd,
      });
    }
    return this.finish(item, input);
  }

  /** Finishes items a crash left PENDING. Returns how many were booked. */
  async retryUnfinished(olderThan: Date): Promise<number> {
    const items = await this.outbox.findUnfinished(olderThan, CREDIT_LATE_SETTLE_PAGE_SIZE);
    let booked = 0;
    for (const item of items) {
      const record = await this.usage.findByReservationId(item.reservationId);
      if (record === null) {
        await this.outbox.markTried(item.id, 'RECORD_MISSING');
        continue;
      }
      const settlement = await this.finish(item, {
        record,
        actualMicroUsd: item.actualMicroUsd,
        surface: null,
        workflow: record.workflow,
      });
      booked += settlement === null ? 0 : 1;
    }
    return booked;
  }

  async list(state: CreditLateSettleState | undefined): Promise<CreditLateSettleView[]> {
    const rows = await this.outbox.findByState(state, CREDIT_LATE_SETTLE_PAGE_SIZE);
    return rows.map((row) => ({
      reservationId: row.reservationId,
      userId: row.userId,
      state: row.state as CreditLateSettleState,
      actualMicroUsd: row.actualMicroUsd.toString(),
      chargedMicroUsd: row.chargedMicroUsd.toString(),
      shortfallMicroUsd: row.shortfallMicroUsd.toString(),
      attempts: row.attempts,
      createdAt: row.createdAt.toISOString(),
      bookedAt: row.bookedAt === null ? null : row.bookedAt.toISOString(),
    }));
  }

  private async finish(
    item: CreditLateSettleRow,
    input: CreditLateSettleInput,
  ): Promise<CreditSettlement | null> {
    const { record } = input;
    const heldTotal = record.creditGrantMicroUsd + record.creditPurchasedMicroUsd;
    // Never negative, never above the hold: a bad amount books nothing rather than paying the user.
    const asked = input.actualMicroUsd < 0n ? 0n : input.actualMicroUsd;
    const wanted = asked < heldTotal ? asked : heldTotal;
    for (let attempt = 0; attempt < CREDIT_LATE_SETTLE_CONTENTION_TRIES; attempt += 1) {
      const outcome = await this.attempt(item, input, wanted);
      if (outcome !== RETRY_AFTER_CONTENTION) {
        return outcome;
      }
    }
    await this.outbox.markTried(item.id, 'WALLET_CONTENDED');
    this.logger.warn(`late settle ${record.reservationId} stays pending, wallet kept moving`);
    return null;
  }

  /** One try against the wallet as it is now; `RETRY_AFTER_CONTENTION` when the wallet moved under it. */
  private async attempt(
    item: CreditLateSettleRow,
    input: CreditLateSettleInput,
    wanted: bigint,
  ): Promise<CreditSettlement | null | typeof RETRY_AFTER_CONTENTION> {
    const { record } = input;
    const wallet = await this.wallets.ensure(record.userId);
    const split = CreditLateSettleService.splitFor(record, wallet, wanted);
    const charged = split.grantMicroUsd + split.purchasedMicroUsd;
    const shortfall = wanted - charged;
    const state = shortfall > 0n ? CreditLateSettleState.SHORT : CreditLateSettleState.BOOKED;
    if (charged === 0n) {
      return this.bookNothing(
        item,
        record,
        wallet,
        wanted === 0n ? CreditLateSettleState.BOOKED : state,
        shortfall,
      );
    }
    const result = await this.outbox.book({
      reservationId: record.reservationId,
      userId: record.userId,
      walletId: wallet.id,
      grantMicroUsd: split.grantMicroUsd,
      purchasedMicroUsd: split.purchasedMicroUsd,
      provider: record.provider,
      model: record.model,
      surface: input.surface,
      workflow: input.workflow,
      sourceEventId: `${CREDIT_LATE_SETTLE_SOURCE_PREFIX}${record.reservationId}`,
      reason: CreditLateSettleService.reasonFor(shortfall),
    });
    if (result.status !== 'BOOKED') {
      return result.status === 'DUPLICATE' ? null : RETRY_AFTER_CONTENTION;
    }
    await this.outbox.markDone({
      id: item.id,
      state,
      chargedMicroUsd: charged,
      shortfallMicroUsd: shortfall,
    });
    this.logger.log(`late settle ${record.reservationId} booked, state=${state}`);
    return CreditLateSettleService.settlement(
      charged,
      result.availableAfterMicroUsd,
      result.periodGrantMicroUsd,
    );
  }

  /** A hold taken on bought credit alone (past the money limit) is never booked against the plan's grant. */
  private static splitFor(
    record: CreditLateSettleInput['record'],
    wallet: { grantMicroUsd: bigint; purchasedMicroUsd: bigint },
    wanted: bigint,
  ): ReturnType<typeof splitDebitAcrossBuckets> {
    const boughtOnly = record.creditGrantMicroUsd === 0n && record.creditPurchasedMicroUsd > 0n;
    return splitDebitAcrossBuckets(
      wanted,
      boughtOnly ? 0n : wallet.grantMicroUsd,
      wallet.purchasedMicroUsd,
    );
  }

  private static reasonFor(shortfall: bigint): string {
    return shortfall > 0n
      ? `${CREDIT_LATE_SETTLE_REASON} (uncovered ${shortfall.toString()} micro-USD)`
      : CREDIT_LATE_SETTLE_REASON;
  }

  /** The wallet cannot pay anything (or nothing is owed): the item is closed with what stayed unpaid. */
  private async bookNothing(
    item: CreditLateSettleRow,
    record: WeightedUsageRecord,
    wallet: UserCreditWallet,
    state: CreditLateSettleState,
    shortfall: bigint,
  ): Promise<CreditSettlement> {
    await this.outbox.markDone({
      id: item.id,
      state,
      chargedMicroUsd: 0n,
      shortfallMicroUsd: shortfall,
    });
    this.logger.warn(`late settle ${record.reservationId} booked nothing, wallet is empty`);
    return CreditLateSettleService.settlement(
      0n,
      wallet.grantMicroUsd + wallet.purchasedMicroUsd,
      wallet.periodGrantMicroUsd,
    );
  }

  private async wasSwept(reservationId: string): Promise<boolean> {
    const rows = await this.ledger.findByReservationId(reservationId);
    return rows.some(
      (row) =>
        row.kind === CreditLedgerKind.RESERVATION_RELEASE &&
        (row.reason === CREDIT_RELEASE_REASON_TIMEOUT ||
          row.reason === CREDIT_HOLD_OVERDRAWN_REASON),
    );
  }

  private static settlement(
    charged: bigint,
    available: bigint,
    periodGrant: bigint,
  ): CreditSettlement {
    return {
      chargedMicroUsd: charged,
      refundedMicroUsd: 0n,
      availableAfterMicroUsd: available,
      periodGrantMicroUsd: periodGrant,
    };
  }
}
