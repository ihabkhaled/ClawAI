import { Injectable } from '@nestjs/common';

import { CreditLedgerKind } from '../../../generated/prisma';
import {
  CREDIT_JOB_REFUND_REASONS,
  CREDIT_JOB_REFUND_SOURCE_PREFIX,
} from '../constants/credit-job-refund.constants';
import { CreditLedgerRepository } from '../repositories/credit-ledger.repository';
import {
  type CreditHoldRefund,
  type CreditJobRefundInput,
  type CreditJobRefundResult,
} from '../types/credit-job-refund.types';
import { planCreditHoldRefunds } from '../utilities/credit-job-refund.utility';
import { CreditWalletService } from './credit-wallet.service';

/**
 * Gives a user back everything their wallet paid for named holds, for a piece of work that delivered
 * nothing (a Highlight Studio job with no clips, a file try that failed on our side). Repeating it moves
 * no money: each hold has one refund row, enforced by the ledger's unique key. A job that keeps a part of what it
 * was paid names its batch, and all its holds are returned in that one batch.
 */
@Injectable()
export class CreditJobRefundService {
  constructor(
    private readonly ledger: CreditLedgerRepository,
    private readonly wallets: CreditWalletService,
  ) {}

  async refund(input: CreditJobRefundInput): Promise<CreditJobRefundResult> {
    const holds = await this.ledger.findHoldsByRequestIds(
      input.userId,
      input.requestIds,
      input.since,
    );
    const reservationIds = [
      ...new Set(
        holds.flatMap((hold) => (hold.reservationId === null ? [] : [hold.reservationId])),
      ),
    ];
    if (reservationIds.length === 0) return { pending: false, refundedMicroUsd: 0 };
    const rows = await this.ledger.findRowsByReservationIds(
      input.userId,
      reservationIds,
      input.since,
    );
    // A hold still open may yet be charged: refunding now would leave that charge with the user.
    const closed = new Set(
      rows.flatMap((row) =>
        row.kind === CreditLedgerKind.RESERVATION_RELEASE ? [row.reservationId] : [],
      ),
    );
    if (reservationIds.some((id) => !closed.has(id))) return { pending: true, refundedMicroUsd: 0 };
    const refunds = planCreditHoldRefunds(
      reservationIds,
      rows,
      input.batchKey === undefined
        ? undefined
        : { keepMicroUsd: input.keepMicroUsd, batchKey: input.batchKey },
    );
    if (refunds.length > 0) {
      const wallet = await this.wallets.ensure(input.userId);
      await this.wallets.applyJobRefunds({
        userId: input.userId,
        walletId: wallet.id,
        refunds,
        reason: CREDIT_JOB_REFUND_REASONS[input.reason ?? 'NO_CLIPS'],
        ...(input.kind === undefined ? {} : { kind: input.kind }),
      });
    }
    const earlier = rows.filter((row) =>
      row.sourceEventId?.startsWith(CREDIT_JOB_REFUND_SOURCE_PREFIX),
    );
    const total =
      earlier.reduce((sum, row) => sum + row.grantDeltaMicroUsd + row.purchasedDeltaMicroUsd, 0n) +
      CreditJobRefundService.sum(refunds);
    return { pending: false, refundedMicroUsd: Number(total) };
  }

  private static sum(refunds: readonly CreditHoldRefund[]): bigint {
    return refunds.reduce(
      (total, refund) => total + refund.split.grantMicroUsd + refund.split.purchasedMicroUsd,
      0n,
    );
  }
}
