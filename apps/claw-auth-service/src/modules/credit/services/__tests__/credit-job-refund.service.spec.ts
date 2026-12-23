import { beforeEach, describe, expect, it, vi } from 'vitest';

import { CreditLedgerKind } from '../../../../generated/prisma';
import type { CreditLedgerRepository } from '../../repositories/credit-ledger.repository';
import type { CreditHoldRefund, CreditRefundableRow } from '../../types/credit-job-refund.types';
import { CreditJobRefundService } from '../credit-job-refund.service';
import type { CreditWalletService } from '../credit-wallet.service';

const INPUT = {
  userId: 'user-1',
  since: new Date('2026-12-01T00:00:00Z'),
  requestIds: ['hl:job:analysis:0-600', 'hlm:job:pick', 'hlm:job:pick:repair'],
};

let rows: CreditRefundableRow[];
let holds: Array<{ requestId: string; reservationId: string }>;
const applyJobRefunds = vi.fn(async (params: { refunds: readonly CreditHoldRefund[] }) => {
  for (const refund of params.refunds) {
    rows.push({
      reservationId: refund.reservationId,
      kind: CreditLedgerKind.PROVIDER_FAILURE_REFUND,
      grantDeltaMicroUsd: refund.split.grantMicroUsd,
      purchasedDeltaMicroUsd: refund.split.purchasedMicroUsd,
      sourceEventId: refund.sourceEventId,
    });
  }
});

const service = new CreditJobRefundService(
  {
    findHoldsByRequestIds: async () => holds,
    findRowsByReservationIds: async () => [...rows],
  } as unknown as CreditLedgerRepository,
  { ensure: async () => ({ id: 'wallet-1' }), applyJobRefunds } as unknown as CreditWalletService,
);

function row(
  reservationId: string,
  kind: CreditLedgerKind,
  grant = 0n,
  purchased = 0n,
): CreditRefundableRow {
  return {
    reservationId,
    kind,
    grantDeltaMicroUsd: grant,
    purchasedDeltaMicroUsd: purchased,
    sourceEventId: null,
  };
}

const settled = (id: string, grant: bigint, purchased: bigint): CreditRefundableRow[] => [
  row(id, CreditLedgerKind.RESERVATION),
  row(id, CreditLedgerKind.RESERVATION_RELEASE),
  row(id, CreditLedgerKind.CONSUMPTION, -grant, -purchased),
];

beforeEach(() => {
  applyJobRefunds.mockClear();
  holds = [
    { requestId: 'hl:job:analysis:0-600', reservationId: 'r1' },
    { requestId: 'hlm:job:pick', reservationId: 'r2' },
  ];
  rows = [...settled('r1', 100n, 20n), ...settled('r2', 0n, 7n)];
});

describe('CreditJobRefundService', () => {
  it('returns every debit to the bucket it came from', async () => {
    await expect(service.refund(INPUT)).resolves.toEqual({ pending: false, refundedMicroUsd: 127 });

    expect(applyJobRefunds).toHaveBeenCalledWith(
      expect.objectContaining({
        refunds: [
          {
            reservationId: 'r1',
            sourceEventId: 'job-refund:r1',
            split: { grantMicroUsd: 100n, purchasedMicroUsd: 20n },
          },
          {
            reservationId: 'r2',
            sourceEventId: 'job-refund:r2',
            split: { grantMicroUsd: 0n, purchasedMicroUsd: 7n },
          },
        ],
      }),
    );
  });

  it('moves nothing the second time and reports the same total', async () => {
    await service.refund(INPUT);

    await expect(service.refund(INPUT)).resolves.toEqual({ pending: false, refundedMicroUsd: 127 });
    expect(applyJobRefunds).toHaveBeenCalledTimes(1);
  });

  describe('a refund that keeps part of the charge (a bought Deep research budget, ADR-311)', () => {
    const ONE = { ...INPUT, requestIds: ['hl:job:analysis:0-600'] };

    beforeEach(() => {
      holds = [{ requestId: 'hl:job:analysis:0-600', reservationId: 'r1' }];
    });

    it('returns the charge less what stays paid, taking the kept part from the grant bucket first', async () => {
      await expect(service.refund({ ...ONE, keepMicroUsd: 30n })).resolves.toEqual({
        pending: false,
        refundedMicroUsd: 90,
      });

      expect(applyJobRefunds).toHaveBeenCalledWith(
        expect.objectContaining({
          refunds: [
            expect.objectContaining({ split: { grantMicroUsd: 70n, purchasedMicroUsd: 20n } }),
          ],
        }),
      );
    });

    it('reaches into the purchased bucket only when the grant bucket is used up', async () => {
      await service.refund({ ...ONE, keepMicroUsd: 110n });

      expect(applyJobRefunds).toHaveBeenCalledWith(
        expect.objectContaining({
          refunds: [
            expect.objectContaining({ split: { grantMicroUsd: 0n, purchasedMicroUsd: 10n } }),
          ],
        }),
      );
    });

    it('returns nothing when everything stays paid, and never more than was paid', async () => {
      await expect(service.refund({ ...ONE, keepMicroUsd: 120n })).resolves.toEqual({
        pending: false,
        refundedMicroUsd: 0,
      });
      expect(applyJobRefunds).not.toHaveBeenCalled();
    });

    it('passes the ledger kind of the refund rows on, and leaves it to the default when none is asked for', async () => {
      await service.refund({ ...ONE, keepMicroUsd: 30n, kind: CreditLedgerKind.BUDGET_REFUND });
      expect(applyJobRefunds).toHaveBeenLastCalledWith(
        expect.objectContaining({ kind: CreditLedgerKind.BUDGET_REFUND }),
      );

      rows = [...settled('r1', 100n, 20n)];
      applyJobRefunds.mockClear();
      await service.refund({ ...ONE, keepMicroUsd: 30n });
      expect(applyJobRefunds.mock.calls[0]?.[0]).not.toHaveProperty('kind');
    });

    it('treats a negative keep as 0 and moves nothing twice', async () => {
      await service.refund({ ...ONE, keepMicroUsd: -5n });
      await expect(service.refund({ ...ONE, keepMicroUsd: 100n })).resolves.toEqual({
        pending: false,
        refundedMicroUsd: 120,
      });
      expect(applyJobRefunds).toHaveBeenCalledTimes(1);
    });
  });

  it('words the ledger row for the kind of job, so a file refund never says clips', async () => {
    await service.refund({ ...INPUT, reason: 'NO_FILE' });

    expect(applyJobRefunds).toHaveBeenLastCalledWith(
      expect.objectContaining({ reason: 'Refund: no file was made' }),
    );

    rows = [...settled('r1', 100n, 20n), ...settled('r2', 0n, 7n)];
    applyJobRefunds.mockClear();
    await service.refund(INPUT);
    expect(applyJobRefunds).toHaveBeenLastCalledWith(
      expect.objectContaining({ reason: 'Refund: the job delivered no clips' }),
    );
  });

  it('waits while any hold is still open', async () => {
    holds.push({ requestId: 'hlm:job:pick:repair', reservationId: 'r3' });
    rows.push(row('r3', CreditLedgerKind.RESERVATION));

    await expect(service.refund(INPUT)).resolves.toEqual({ pending: true, refundedMicroUsd: 0 });
    expect(applyJobRefunds).not.toHaveBeenCalled();
  });

  it('refunds nothing for released holds and unknown request ids', async () => {
    rows = [
      row('r1', CreditLedgerKind.RESERVATION),
      row('r1', CreditLedgerKind.RESERVATION_RELEASE),
      row('r2', CreditLedgerKind.RESERVATION),
      row('r2', CreditLedgerKind.RESERVATION_RELEASE),
    ];
    await expect(service.refund(INPUT)).resolves.toEqual({ pending: false, refundedMicroUsd: 0 });

    holds = [];
    await expect(service.refund(INPUT)).resolves.toEqual({ pending: false, refundedMicroUsd: 0 });
    expect(applyJobRefunds).not.toHaveBeenCalled();
  });
});
