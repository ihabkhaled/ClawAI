import { Injectable } from '@nestjs/common';
import type { PaygHold } from '@claw/shared-entitlements';
import { HighlightErrorCode } from '@claw/shared-types';

import { HighlightSpendKind, type HighlightSpendReservation } from '../../../../generated/prisma';
import { HighlightChargeOutcomeKind } from '../../contracts/enums/highlight-charge-outcome-kind.enum';
import { HighlightSplitOpenKind } from '../../contracts/enums/highlight-split-open-kind.enum';
import { HighlightError } from '../../contracts/errors/highlight.error';
import type { HighlightSplitChargePort } from '../../contracts/ports/highlight-split-charge.port';
import type {
  HighlightChargeOutcome,
  HighlightFixedCharge,
} from '../../contracts/types/highlight-charge.types';
import type { HighlightSplitOpen } from '../../contracts/types/highlight-split-charge.types';
import { HighlightKeyedQueueService } from '../../shared/services/highlight-keyed-queue.service';
import { HighlightFixedOpenKind } from '../enums/highlight-fixed-open-kind.enum';
import { HighlightSpendRepository } from '../repositories/highlight-spend.repository';
import type { HighlightFixedOpen } from '../types/highlight-billing.types';
import { highlightDueMicroUsd } from '../utilities/highlight-fixed-charge.utility';
import { highlightHoldHandle, highlightUnmeteredHold } from '../utilities/highlight-hold.utility';
import { HighlightFixedChargeManager } from './highlight-fixed-charge.manager';

/**
 * The fixed charge of `HighlightFixedChargeManager`, cut at the point where the work runs, so the
 * work can run in the highlight worker while the ledger and the hold stay here. Nothing about the
 * order changes: ledger row before finalize, one open reservation per key, never a second hold for
 * an unconfirmed finalize. What is new is that each step can be asked twice.
 */
@Injectable()
export class HighlightSplitChargeManager implements HighlightSplitChargePort {
  constructor(
    private readonly fixed: HighlightFixedChargeManager,
    private readonly repository: HighlightSpendRepository,
    private readonly queue: HighlightKeyedQueueService,
  ) {}

  open(charge: HighlightFixedCharge, generation: number): Promise<HighlightSplitOpen> {
    return this.queue.serialize(charge.idempotencyKey, async () => {
      const held = await this.openRow(charge.jobId, generation, charge.idempotencyKey);
      // The answer to an earlier open was lost: the same reservation, and auth reuses its hold.
      const opened =
        held?.reservedMicroUsd === charge.amountMicroUsd
          ? await this.fixed.holdFor(charge, this.ticketOf(held))
          : await this.fixed.open(charge);
      return this.opened(opened);
    });
  }

  commit(
    charge: HighlightFixedCharge,
    generation: number,
    dueMicroUsd: bigint,
  ): Promise<HighlightChargeOutcome<null>> {
    return this.queue.serialize(charge.idempotencyKey, async () => {
      const recorded = await this.repository.findCharge(charge.idempotencyKey);
      if (recorded !== null) {
        // The answer to an earlier commit was lost: the ledger is the answer.
        await this.fixed.settleRecorded(charge, recorded);
        return this.completed(recorded.microUsd);
      }
      if (charge.amountMicroUsd === 0n) {
        await this.fixed.recordFree(charge);
        return this.completed(0n);
      }
      const row = await this.openRow(charge.jobId, generation, charge.idempotencyKey);
      if (row === null) throw new HighlightError(HighlightErrorCode.HIGHLIGHT_INVALID_STATE);
      return this.fixed.settleWork({
        charge,
        ticket: this.ticketOf(row),
        hold: this.holdOf(row),
        heldAtMs: row.createdAt.getTime(),
        value: null,
        due: highlightDueMicroUsd(charge.amountMicroUsd, dueMicroUsd),
      });
    });
  }

  abort(jobId: string, generation: number, idempotencyKey: string): Promise<void> {
    return this.queue.serialize(idempotencyKey, async () => {
      const row = await this.openRow(jobId, generation, idempotencyKey);
      if (row === null) return;
      const recorded = await this.repository.findCharge(idempotencyKey);
      // A hold the ledger already names belongs to that charge: it is never released here.
      const isCharged = recorded !== null && recorded.reservationId === row.paygReservationId;
      const hold = isCharged || row.paygReservationId === null ? null : this.holdOf(row);
      await this.fixed.abandon(this.ticketOf(row), hold);
    });
  }

  async charged(idempotencyKey: string, jobId: string, userId: string): Promise<bigint | null> {
    const recorded = await this.repository.findCharge(idempotencyKey);
    if (recorded === null) return null;
    await this.fixed.settleRecorded({ jobId, userId }, recorded);
    return recorded.microUsd;
  }

  private async openRow(
    jobId: string,
    generation: number,
    idempotencyKey: string,
  ): Promise<HighlightSpendReservation | null> {
    const row = await this.repository.findActiveReservation(idempotencyKey);
    const isOurs =
      row?.jobId === jobId &&
      row.kind === HighlightSpendKind.FIXED &&
      row.generation === generation;
    return isOurs ? row : null;
  }

  private ticketOf(row: HighlightSpendReservation): {
    ticketId: string;
    jobId: string;
    reservedMicroUsd: bigint;
  } {
    return { ticketId: row.id, jobId: row.jobId, reservedMicroUsd: row.reservedMicroUsd };
  }

  /** No stored auth hold means auth metered nothing (or never answered): nothing is charged. */
  private holdOf(row: HighlightSpendReservation): PaygHold {
    return row.paygReservationId === null
      ? highlightUnmeteredHold()
      : highlightHoldHandle(row.paygReservationId);
  }

  private opened(opened: HighlightFixedOpen): HighlightSplitOpen {
    switch (opened.kind) {
      case HighlightFixedOpenKind.PAUSED: {
        return { kind: HighlightSplitOpenKind.PAUSED, reason: opened.reason };
      }
      case HighlightFixedOpenKind.CHARGED: {
        return { kind: HighlightSplitOpenKind.CHARGED };
      }
      case HighlightFixedOpenKind.FREE:
      case HighlightFixedOpenKind.HELD: {
        return { kind: HighlightSplitOpenKind.OPEN };
      }
    }
  }

  private completed(chargedMicroUsd: bigint): HighlightChargeOutcome<null> {
    return { kind: HighlightChargeOutcomeKind.COMPLETED, value: null, chargedMicroUsd };
  }
}
