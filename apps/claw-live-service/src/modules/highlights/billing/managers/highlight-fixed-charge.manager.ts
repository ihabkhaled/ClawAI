import { Injectable, Logger } from '@nestjs/common';
import type { PaygHold } from '@claw/shared-entitlements';
import { HighlightErrorCode, HighlightPauseReason } from '@claw/shared-types';

import { HighlightSpendKind, type HighlightUsageCharge } from '../../../../generated/prisma';
import { HighlightLeaseLostError } from '../../contracts/errors/highlight-lease-lost.error';
import { HighlightError } from '../../contracts/errors/highlight.error';
import { HighlightChargeOutcomeKind } from '../../contracts/enums/highlight-charge-outcome-kind.enum';
import { HighlightSpendOutcomeKind } from '../../contracts/enums/highlight-spend-outcome-kind.enum';
import type {
  HighlightChargeOutcome,
  HighlightFixedCharge,
  HighlightSpendTicket,
} from '../../contracts/types/highlight-charge.types';
import { HIGHLIGHT_HOLD_RENEW_AGE_MS } from '../constants/highlight-billing.constants';
import { HighlightFixedCommitKind } from '../enums/highlight-fixed-commit-kind.enum';
import { HighlightFixedHoldKind } from '../enums/highlight-fixed-hold-kind.enum';
import { HighlightSpendRepository } from '../repositories/highlight-spend.repository';
import type {
  HighlightFixedLedgerEntry,
  HighlightFixedWorkDone,
} from '../types/highlight-billing.types';
import {
  assertHighlightFixedCharge,
  highlightDueMicroUsd,
} from '../utilities/highlight-fixed-charge.utility';
import { highlightHoldHandle } from '../utilities/highlight-hold.utility';
import { isHighlightUniqueViolation } from '../utilities/highlight-prisma-error.utility';
import { HighlightFixedHoldManager } from './highlight-fixed-hold.manager';
import { HighlightSpendManager } from './highlight-spend.manager';

/**
 * One fixed-price unit: reserve against the approved maximum, hold, run the work, write the ledger
 * row, then settle the hold. The whole price is reserved and held; what the ledger, the job and auth
 * get is what is due for the work done (`dueFor`), never more than the hold.
 *
 * Why a replay can never charge twice: auth reuses only an OPEN hold, so after a finalize a second
 * reserve with the same requestId takes a new one. The ledger row (unique `idempotencyKey`) is
 * therefore read first and written BEFORE the finalize. A crash between the two leaves the hold open:
 * a replay settles that same hold, and otherwise auth releases it (under-charged, never twice). After
 * a release nothing is in the ledger, so the replay charges once.
 */
@Injectable()
export class HighlightFixedChargeManager {
  private readonly logger = new Logger(HighlightFixedChargeManager.name);

  constructor(
    private readonly repository: HighlightSpendRepository,
    private readonly spend: HighlightSpendManager,
    private readonly holds: HighlightFixedHoldManager,
  ) {}

  async run<TResult>(
    charge: HighlightFixedCharge,
    work: () => Promise<TResult>,
    dueFor?: (value: TResult) => bigint,
  ): Promise<HighlightChargeOutcome<TResult>> {
    assertHighlightFixedCharge(charge);
    charge.signal.throwIfAborted();
    const recorded = await this.repository.findCharge(charge.idempotencyKey);
    if (recorded !== null) return this.replay(charge, recorded, work);
    if (charge.amountMicroUsd === 0n) return this.runFree(charge, work);
    const reservation = await this.spend.reserve({
      jobId: charge.jobId,
      kind: HighlightSpendKind.FIXED,
      reservationKey: charge.idempotencyKey,
      maxMicroUsd: charge.amountMicroUsd,
    });
    return reservation.kind === HighlightSpendOutcomeKind.PAUSED
      ? { kind: HighlightChargeOutcomeKind.PAUSED, reason: reservation.reason }
      : this.runReserved(charge, reservation.ticket, work, dueFor);
  }

  private async runReserved<TResult>(
    charge: HighlightFixedCharge,
    ticket: HighlightSpendTicket,
    work: () => Promise<TResult>,
    dueFor?: (value: TResult) => bigint,
  ): Promise<HighlightChargeOutcome<TResult>> {
    // Another holder may have charged the key between the first look and the reservation.
    const recorded = await this.repository.findCharge(charge.idempotencyKey);
    if (recorded !== null) {
      await this.spend.settle(ticket, 0n);
      return this.replay(charge, recorded, work);
    }
    let hold: PaygHold | null = null;
    let value: TResult;
    let due: bigint;
    try {
      const taken = await this.takeAttached(charge, ticket);
      if (taken.kind === HighlightFixedHoldKind.REFUSED) return await this.pauseForCredit(ticket);
      hold = taken.hold;
      value = await work();
      charge.signal.throwIfAborted();
      due = highlightDueMicroUsd(charge.amountMicroUsd, dueFor?.(value));
      if (Date.now() - taken.heldAtMs > HIGHLIGHT_HOLD_RENEW_AGE_MS) {
        // auth is about to reclaim this hold: give it back and take a fresh one before settling.
        await this.holds.release(hold);
        hold = null;
        const renewed = await this.takeAttached(charge, ticket);
        if (renewed.kind === HighlightFixedHoldKind.REFUSED) {
          return await this.pauseForCredit(ticket);
        }
        hold = renewed.hold;
      }
    } catch (error: unknown) {
      await this.abandon(ticket, hold);
      throw error;
    }
    return this.commit({ charge, ticket, hold, value, due });
  }

  private async takeAttached(
    charge: HighlightFixedCharge,
    ticket: HighlightSpendTicket,
  ): ReturnType<HighlightFixedHoldManager['take']> {
    const taken = await this.holds.take(charge);
    if (taken.kind === HighlightFixedHoldKind.HELD && taken.hold.reservationId !== null) {
      try {
        await this.repository.attachPaygHold(ticket.ticketId, taken.hold.reservationId);
      } catch (error: unknown) {
        await this.holds.release(taken.hold);
        throw error;
      }
    }
    return taken;
  }

  private async commit<TResult>(
    done: HighlightFixedWorkDone<TResult>,
  ): Promise<HighlightChargeOutcome<TResult>> {
    const { charge, ticket, hold, value } = done;
    // An unmetered hold (administrator, metering off) moves no money: the ledger says so.
    const charged = hold.metered ? done.due : 0n;
    const entry = this.entry(charge, charged, hold.reservationId);
    const committed = await this.repository
      .commitFixed(ticket.ticketId, entry)
      .catch((error: unknown) => this.resolveFailedCommit(entry, ticket, hold, error));
    if (committed !== HighlightFixedCommitKind.COMMITTED) {
      const winner = await this.repository.findCharge(charge.idempotencyKey);
      // auth may have given both holders the same open hold: never release the winner's.
      await this.abandon(ticket, winner?.reservationId === hold.reservationId ? null : hold);
      if (committed === HighlightFixedCommitKind.LEASE_LOST) throw new HighlightLeaseLostError();
      return { kind: HighlightChargeOutcomeKind.COMPLETED, value, chargedMicroUsd: 0n };
    }
    await this.holds.settle(hold, charged);
    return { kind: HighlightChargeOutcomeKind.COMPLETED, value, chargedMicroUsd: charged };
  }

  /**
   * The ledger write threw: another holder's row (the unique key), a real failure, or a commit whose
   * answer was lost. The ledger decides. When even the ledger cannot be read, the hold is left alone:
   * a replay settles it if the row exists, and auth releases it otherwise.
   */
  private async resolveFailedCommit(
    entry: HighlightFixedLedgerEntry,
    ticket: HighlightSpendTicket,
    hold: PaygHold,
    error: unknown,
  ): Promise<HighlightFixedCommitKind> {
    const row = await this.repository.findCharge(entry.idempotencyKey);
    if (row === null || (isHighlightUniqueViolation(error) && row.jobId !== entry.jobId)) {
      await this.abandon(ticket, hold);
      throw error;
    }
    return row.reservationId === entry.reservationId
      ? HighlightFixedCommitKind.COMMITTED
      : HighlightFixedCommitKind.CHARGED_ELSEWHERE;
  }

  /** The key is already in the ledger: run the work again, charge nothing. */
  private async replay<TResult>(
    charge: HighlightFixedCharge,
    recorded: HighlightUsageCharge,
    work: () => Promise<TResult>,
  ): Promise<HighlightChargeOutcome<TResult>> {
    if (recorded.userId !== charge.userId || recorded.jobId !== charge.jobId) {
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_INVALID_STATE);
    }
    if (recorded.reservationId !== null && recorded.microUsd > 0n) {
      // A crash after the ledger row may have left that hold open. Settling a settled hold is a no-op.
      await this.holds.settleReplayed(
        highlightHoldHandle(recorded.reservationId),
        recorded.microUsd,
      );
    }
    const value = await work();
    return { kind: HighlightChargeOutcomeKind.COMPLETED, value, chargedMicroUsd: 0n };
  }

  /** A zero price (the free plan): no reservation and no hold. */
  private async runFree<TResult>(
    charge: HighlightFixedCharge,
    work: () => Promise<TResult>,
  ): Promise<HighlightChargeOutcome<TResult>> {
    const value = await work();
    charge.signal.throwIfAborted();
    await this.repository.recordZeroCharge(this.entry(charge, 0n, null));
    return { kind: HighlightChargeOutcomeKind.COMPLETED, value, chargedMicroUsd: 0n };
  }

  private async pauseForCredit<TResult>(
    ticket: HighlightSpendTicket,
  ): Promise<HighlightChargeOutcome<TResult>> {
    await this.spend.settle(ticket, 0n);
    return { kind: HighlightChargeOutcomeKind.PAUSED, reason: HighlightPauseReason.CREDITS };
  }

  /** Gives the hold back and closes the reservation at zero. Never throws over the real error. */
  private async abandon(ticket: HighlightSpendTicket, hold: PaygHold | null): Promise<void> {
    if (hold !== null) await this.holds.release(hold);
    try {
      await this.spend.settle(ticket, 0n);
    } catch {
      this.logger.warn(`reservation left open for recovery ticketId=${ticket.ticketId}`);
    }
  }

  private entry(
    charge: HighlightFixedCharge,
    microUsd: bigint,
    reservationId: string | null,
  ): HighlightFixedLedgerEntry {
    return {
      idempotencyKey: charge.idempotencyKey,
      userId: charge.userId,
      jobId: charge.jobId,
      kind: charge.kind,
      units: charge.units,
      microUsd,
      reservationId,
      policyVersion: charge.policyVersion,
    };
  }
}
