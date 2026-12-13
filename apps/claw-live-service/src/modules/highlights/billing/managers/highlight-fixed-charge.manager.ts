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
import { HighlightFixedOpenKind } from '../enums/highlight-fixed-open-kind.enum';
import { HighlightSpendRepository } from '../repositories/highlight-spend.repository';
import type {
  HighlightChargeOwner,
  HighlightFixedHeldWork,
  HighlightFixedLedgerEntry,
  HighlightFixedOpen,
  HighlightFixedWorkDone,
  HighlightPlatformOpen,
  HighlightSpendAllowance,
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
 * therefore read first and written BEFORE the finalize, together with an owed-charge row. A crash
 * between the two leaves the hold open: a replay settles that same hold, and otherwise the owed
 * charge collector collects it, also after auth released it. After a release with nothing in the
 * ledger, the replay charges once.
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
    const opened = await this.open(charge);
    switch (opened.kind) {
      case HighlightFixedOpenKind.PAUSED: {
        return { kind: HighlightChargeOutcomeKind.PAUSED, reason: opened.reason };
      }
      case HighlightFixedOpenKind.CHARGED: {
        const value = await work();
        return { kind: HighlightChargeOutcomeKind.COMPLETED, value, chargedMicroUsd: 0n };
      }
      case HighlightFixedOpenKind.FREE: {
        const value = await work();
        await this.recordFree(charge);
        return { kind: HighlightChargeOutcomeKind.COMPLETED, value, chargedMicroUsd: 0n };
      }
      case HighlightFixedOpenKind.HELD: {
        let value: TResult;
        let due: bigint;
        try {
          value = await work();
          due = highlightDueMicroUsd(charge.amountMicroUsd, dueFor?.(value));
        } catch (error: unknown) {
          await this.abandon(opened.ticket, opened.hold);
          throw error;
        }
        const { ticket, hold, heldAtMs } = opened;
        return this.settleWork({ charge, ticket, hold, heldAtMs, value, due });
      }
    }
  }

  /**
   * Everything before the work: replay a charged key, else reserve against the approved maximum and
   * hold the whole price. The caller then runs the work and ends the unit with `settleWork`,
   * `recordFree` or `abandon`. A key already charged has its hold settled and needs no second step.
   */
  async open(charge: HighlightFixedCharge): Promise<HighlightFixedOpen> {
    assertHighlightFixedCharge(charge);
    charge.signal.throwIfAborted();
    const recorded = await this.repository.findCharge(charge.idempotencyKey);
    if (recorded !== null) {
      await this.settleRecorded(charge, recorded);
      return { kind: HighlightFixedOpenKind.CHARGED };
    }
    if (charge.amountMicroUsd === 0n) return { kind: HighlightFixedOpenKind.FREE };
    const reservation = await this.spend.reserve({
      jobId: charge.jobId,
      kind: HighlightSpendKind.FIXED,
      reservationKey: charge.idempotencyKey,
      maxMicroUsd: charge.amountMicroUsd,
    });
    return reservation.kind === HighlightSpendOutcomeKind.PAUSED
      ? { kind: HighlightFixedOpenKind.PAUSED, reason: reservation.reason }
      : this.holdFor(charge, reservation.ticket);
  }

  /**
   * `open` for a platform call (ADR-303): the reservation is cut to the room left in the call's
   * allowance, and the hold is taken for what was reserved. `null` means the allowance is spent: the
   * caller may run the work without a charge. The caller ends the unit with `settleWork`, `abandon`
   * or (for an unmetered or zero hold) nothing, exactly as after `open`.
   */
  async openWithin(
    charge: HighlightFixedCharge,
    allowance: HighlightSpendAllowance,
  ): Promise<HighlightPlatformOpen | null> {
    assertHighlightFixedCharge(charge);
    charge.signal.throwIfAborted();
    const recorded = await this.repository.findCharge(charge.idempotencyKey);
    if (recorded !== null) {
      await this.settleRecorded(charge, recorded);
      return { charge, open: { kind: HighlightFixedOpenKind.CHARGED } };
    }
    if (charge.amountMicroUsd === 0n)
      return { charge, open: { kind: HighlightFixedOpenKind.FREE } };
    const reservation = await this.spend.reserveWithin({
      jobId: charge.jobId,
      kind: HighlightSpendKind.FIXED,
      reservationKey: charge.idempotencyKey,
      maxMicroUsd: charge.amountMicroUsd,
      allowance,
    });
    if (reservation === null) return null;
    if (reservation.kind === HighlightSpendOutcomeKind.PAUSED) {
      return { charge, open: { kind: HighlightFixedOpenKind.PAUSED, reason: reservation.reason } };
    }
    const held = { ...charge, amountMicroUsd: reservation.ticket.reservedMicroUsd };
    return { charge: held, open: await this.holdFor(held, reservation.ticket) };
  }

  /** Takes (or takes again: auth reuses an open hold) the hold of an open reservation. */
  async holdFor(
    charge: HighlightFixedCharge,
    ticket: HighlightSpendTicket,
  ): Promise<HighlightFixedOpen> {
    // Another holder may have charged the key between the first look and the reservation.
    const recorded = await this.repository.findCharge(charge.idempotencyKey);
    if (recorded !== null) {
      await this.spend.settle(ticket, 0n);
      await this.settleRecorded(charge, recorded);
      return { kind: HighlightFixedOpenKind.CHARGED };
    }
    try {
      const taken = await this.takeAttached(charge, ticket);
      if (taken.kind === HighlightFixedHoldKind.REFUSED) {
        return { kind: HighlightFixedOpenKind.PAUSED, reason: await this.pauseForCredit(ticket) };
      }
      const { hold, heldAtMs } = taken;
      return { kind: HighlightFixedOpenKind.HELD, ticket, hold, heldAtMs };
    } catch (error: unknown) {
      await this.abandon(ticket, null);
      throw error;
    }
  }

  /** The work is done: renew an old hold, write the ledger row, then settle the hold. */
  async settleWork<TResult>(
    done: HighlightFixedHeldWork<TResult>,
  ): Promise<HighlightChargeOutcome<TResult>> {
    const { charge, ticket, value, due } = done;
    let hold: PaygHold | null = done.hold;
    try {
      charge.signal.throwIfAborted();
      if (Date.now() - done.heldAtMs > HIGHLIGHT_HOLD_RENEW_AGE_MS) {
        // auth is about to reclaim this hold: give it back and take a fresh one before settling.
        await this.holds.release(done.hold);
        hold = null;
        const renewed = await this.takeAttached(charge, ticket);
        if (renewed.kind === HighlightFixedHoldKind.REFUSED) {
          const reason = await this.pauseForCredit(ticket);
          return { kind: HighlightChargeOutcomeKind.PAUSED, reason };
        }
        hold = renewed.hold;
      }
    } catch (error: unknown) {
      await this.abandon(ticket, hold);
      throw error;
    }
    return this.commit({ charge, ticket, hold: hold ?? done.hold, value, due });
  }

  /** A zero price (the free plan): no reservation and no hold, one ledger row after the work. */
  async recordFree(charge: HighlightFixedCharge): Promise<void> {
    charge.signal.throwIfAborted();
    await this.repository.recordZeroCharge(this.entry(charge, 0n, null));
  }

  /**
   * A key already in the ledger: only its own user and job may replay it. A crash after the ledger
   * row may have left that hold open; settling a settled hold is a no-op.
   */
  async settleRecorded(
    charge: HighlightChargeOwner,
    recorded: HighlightUsageCharge,
  ): Promise<void> {
    if (recorded.userId !== charge.userId || recorded.jobId !== charge.jobId) {
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_INVALID_STATE);
    }
    if (recorded.reservationId !== null && recorded.microUsd > 0n) {
      const confirmed = await this.holds.settleReplayed(
        highlightHoldHandle(recorded.reservationId),
        recorded.microUsd,
      );
      if (confirmed) await this.collected(recorded.idempotencyKey);
    }
  }

  /** Gives the hold back and closes the reservation at zero. Never throws over the real error. */
  async abandon(ticket: HighlightSpendTicket, hold: PaygHold | null): Promise<void> {
    if (hold !== null) await this.holds.release(hold);
    try {
      await this.spend.settle(ticket, 0n);
    } catch {
      this.logger.warn(`reservation left open for recovery ticketId=${ticket.ticketId}`);
    }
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
    if (await this.holds.settle(hold, charged)) await this.collected(charge.idempotencyKey);
    return { kind: HighlightChargeOutcomeKind.COMPLETED, value, chargedMicroUsd: charged };
  }

  /** Closes the owed row. A failed write is harmless: the collector finds the debit and closes it. */
  private async collected(chargeKey: string): Promise<void> {
    try {
      await this.repository.markCollected(chargeKey);
    } catch {
      this.logger.warn(`owed charge not closed, the collector will chargeKey=${chargeKey}`);
    }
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

  private async pauseForCredit(ticket: HighlightSpendTicket): Promise<HighlightPauseReason> {
    await this.spend.settle(ticket, 0n);
    return HighlightPauseReason.CREDITS;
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
