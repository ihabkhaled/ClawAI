import { randomUUID } from 'node:crypto';

import { Injectable } from '@nestjs/common';

import { HighlightSpendKind } from '../../../../generated/prisma';
import type { ChargePort } from '../../contracts/ports/highlight-charge.port';
import type { HighlightModelSpendPort } from '../../contracts/ports/highlight-model-spend.port';
import type {
  HighlightChargeOutcome,
  HighlightFixedCharge,
  HighlightSpendReservation,
  HighlightSpendTicket,
} from '../../contracts/types/highlight-charge.types';
import { HIGHLIGHT_ANONYMOUS_SPEND_KEY_PREFIX } from '../constants/highlight-billing.constants';
import { HighlightFixedChargeManager } from '../managers/highlight-fixed-charge.manager';
import { HighlightSpendManager } from '../managers/highlight-spend.manager';

/** ChargePort (HIGHLIGHT_CHARGE_PORT), also provided as the model gateway's spend port. */
@Injectable()
export class HighlightChargeService implements ChargePort, HighlightModelSpendPort {
  constructor(
    private readonly fixed: HighlightFixedChargeManager,
    private readonly spend: HighlightSpendManager,
  ) {}

  withFixedCharge<TResult>(
    charge: HighlightFixedCharge,
    work: () => Promise<TResult>,
    dueFor?: (value: TResult) => bigint,
  ): Promise<HighlightChargeOutcome<TResult>> {
    return this.fixed.run(charge, work, dueFor);
  }

  reserveSpend(jobId: string, maxMicroUsd: bigint): Promise<HighlightSpendReservation> {
    return this.reserveModelSpend(
      jobId,
      `${HIGHLIGHT_ANONYMOUS_SPEND_KEY_PREFIX}${randomUUID()}`,
      maxMicroUsd,
    );
  }

  reserveModelSpend(
    jobId: string,
    requestId: string,
    maxMicroUsd: bigint,
  ): Promise<HighlightSpendReservation> {
    return this.spend.reserve({
      jobId,
      kind: HighlightSpendKind.MODEL,
      reservationKey: requestId,
      maxMicroUsd,
    });
  }

  settleSpend(ticket: HighlightSpendTicket, actualMicroUsd: bigint | null): Promise<bigint> {
    return this.spend.settle(ticket, actualMicroUsd);
  }

  settleRecordedModelSpend(jobId: string, requestId: string, microUsd: bigint): Promise<bigint> {
    return this.spend.settleOpen(jobId, requestId, microUsd);
  }
}
