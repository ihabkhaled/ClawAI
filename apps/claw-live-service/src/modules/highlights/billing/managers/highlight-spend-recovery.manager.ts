import { Inject, Injectable, Logger } from '@nestjs/common';
import { type PaygHold, PaygMeter } from '@claw/shared-entitlements';

import { HighlightSpendKind } from '../../../../generated/prisma';
import { HIGHLIGHT_PAYG_METER } from '../constants/highlight-billing-tokens.constants';
import { HighlightSpendRepository } from '../repositories/highlight-spend.repository';
import type { HighlightOpenReservation } from '../types/highlight-billing.types';
import { highlightHoldHandle } from '../utilities/highlight-hold.utility';

/**
 * Closes reservations whose holder is gone (a crash, a lost lease). A FIXED one gives its auth hold
 * back and counts nothing: a fixed price is charged only through its ledger row, which commits in
 * the same transaction that closes the reservation, so an open one was never charged. A MODEL one
 * counts what the gateway recorded under its request id, and nothing without a record: a pick is
 * charged only after its record exists (ADR-250).
 */
@Injectable()
export class HighlightSpendRecoveryManager {
  private readonly logger = new Logger(HighlightSpendRecoveryManager.name);

  constructor(
    private readonly repository: HighlightSpendRepository,
    @Inject(HIGHLIGHT_PAYG_METER) private readonly payg: PaygMeter,
  ) {}

  /** Before a new reservation: closes the rows an earlier claim of this job left open. */
  async recoverSupersededForJob(jobId: string): Promise<number> {
    const open = await this.repository.findOpenForJob(jobId);
    return this.recover(open.filter((row) => row.generation !== row.job.generation));
  }

  /** The sweep: closes open rows of jobs that no worker holds any more. */
  async recoverAbandoned(leaseEndedBefore: Date, limit: number): Promise<number> {
    return this.recover(await this.repository.findAbandoned(leaseEndedBefore, limit));
  }

  private async recover(rows: readonly HighlightOpenReservation[]): Promise<number> {
    let recovered = 0;
    for (const row of rows) {
      const counted =
        row.kind === HighlightSpendKind.FIXED
          ? await this.releaseFixed(row)
          : ((await this.repository.findRecordedCallCharge(row.jobId, row.reservationKey)) ?? 0n);
      await this.repository.settle(row.id, counted);
      recovered += 1;
      this.logger.warn(
        `recovered an abandoned spend reservation ticketId=${row.id} jobId=${row.jobId} kind=${row.kind}`,
      );
    }
    return recovered;
  }

  /** The hold goes back BEFORE the row closes, so no new holder can reuse it meanwhile. */
  private async releaseFixed(row: HighlightOpenReservation): Promise<bigint> {
    if (row.paygReservationId !== null) {
      const hold: PaygHold = highlightHoldHandle(row.paygReservationId);
      await this.payg.release(hold, 'CANCELLED');
    }
    return 0n;
  }
}
