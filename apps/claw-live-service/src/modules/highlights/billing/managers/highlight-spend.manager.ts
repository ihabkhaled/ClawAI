import { Injectable, Logger } from '@nestjs/common';
import { HighlightErrorCode, HighlightPauseReason } from '@claw/shared-types';

import { HighlightLeaseLostError } from '../../contracts/errors/highlight-lease-lost.error';
import { HighlightError } from '../../contracts/errors/highlight.error';
import { HighlightSpendOutcomeKind } from '../../contracts/enums/highlight-spend-outcome-kind.enum';
import type {
  HighlightSpendReservation,
  HighlightSpendTicket,
} from '../../contracts/types/highlight-charge.types';
import { HighlightReserveRecordKind } from '../enums/highlight-reserve-record-kind.enum';
import { HighlightSpendRepository } from '../repositories/highlight-spend.repository';
import type { HighlightSpendRequest } from '../types/highlight-billing.types';
import { HighlightSpendRecoveryManager } from './highlight-spend-recovery.manager';

/** The job's approved maximum as persisted reservations: reserve, then settle exactly once. */
@Injectable()
export class HighlightSpendManager {
  private readonly logger = new Logger(HighlightSpendManager.name);

  constructor(
    private readonly repository: HighlightSpendRepository,
    private readonly recovery: HighlightSpendRecoveryManager,
  ) {}

  async reserve(request: HighlightSpendRequest): Promise<HighlightSpendReservation> {
    const placed = await this.reserveWithin(request);
    // Only a request that names an allowance can answer null.
    if (placed === null) throw new HighlightError(HighlightErrorCode.HIGHLIGHT_INVALID_STATE);
    return placed;
  }

  /**
   * `reserve` for a request with an allowance (a platform charge, ADR-303): the reservation is cut to
   * the room the allowance has left, and `null` means there is none.
   */
  async reserveWithin(request: HighlightSpendRequest): Promise<HighlightSpendReservation | null> {
    if (request.maxMicroUsd < 0n) throw new RangeError('a spend maximum cannot be negative');
    await this.recovery.recoverSupersededForJob(request.jobId);
    const record = await this.repository.reserve(request);
    switch (record.kind) {
      case HighlightReserveRecordKind.RESERVED:
        return { kind: HighlightSpendOutcomeKind.RESERVED, ticket: record.ticket };
      case HighlightReserveRecordKind.CAP_EXCEEDED:
        return {
          kind: HighlightSpendOutcomeKind.PAUSED,
          reason: HighlightPauseReason.APPROVED_CAP,
        };
      case HighlightReserveRecordKind.ALLOWANCE_SPENT:
        return null;
      case HighlightReserveRecordKind.KEY_BUSY:
        this.logger.warn(`a reservation is already open jobId=${request.jobId}`);
        throw new HighlightError(HighlightErrorCode.HIGHLIGHT_INVALID_STATE);
      case HighlightReserveRecordKind.JOB_STOPPED:
        throw new HighlightLeaseLostError();
    }
  }

  /** Settles the open reservation a request id still has, if it belongs to this job. */
  async settleOpen(jobId: string, reservationKey: string, microUsd: bigint): Promise<bigint> {
    const open = await this.repository.findActiveReservation(reservationKey);
    return open?.jobId === jobId
      ? ((await this.repository.settle(open.id, microUsd)) ?? microUsd)
      : microUsd;
  }

  /** `null` counts the reserved maximum. Returns what the job's total holds for this ticket. */
  async settle(ticket: HighlightSpendTicket, actualMicroUsd: bigint | null): Promise<bigint> {
    if (actualMicroUsd !== null && actualMicroUsd < 0n) {
      throw new RangeError('a settled cost cannot be negative');
    }
    const counted = await this.repository.settle(ticket.ticketId, actualMicroUsd);
    return counted ?? 0n;
  }
}
