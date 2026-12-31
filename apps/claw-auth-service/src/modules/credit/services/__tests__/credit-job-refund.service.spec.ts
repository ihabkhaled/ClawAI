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
const applyAll = async (params: { refunds: readonly CreditHoldRefund[] }): Promise<void> => {
  for (const refund of params.refunds) {
    rows.push({
      reservationId: refund.reservationId,
      kind: CreditLedgerKind.PROVIDER_FAILURE_REFUND,
      grantDeltaMicroUsd: refund.split.grantMicroUsd,
      purchasedDeltaMicroUsd: refund.split.purchasedMicroUsd,
      sourceEventId: refund.sourceEventId,
    });
  }
};
const applyJobRefunds = vi.fn(applyAll);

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
  applyJobRefunds.mockReset().mockImplementation(applyAll);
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
    const ONE = {
      ...INPUT,
      requestIds: ['hl:job:analysis:0-600'],
      batchKey: 'dr-settle:adm-1:0',
    };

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

  describe('one job paid with several charges (a bought budget and its top-ups)', () => {
    const BATCH = 'dr-settle:adm-1:0';
    const JOB = { ...INPUT, requestIds: ['base', 'x1'], batchKey: BATCH };
    const back = (): bigint =>
      rows
        .filter((entry) => entry.sourceEventId !== null)
        .reduce((sum, entry) => sum + entry.grantDeltaMicroUsd + entry.purchasedDeltaMicroUsd, 0n);
    /** The database's part: a batch lands whole or, when one key exists already, not at all. */
    const landOnce = async (params: { refunds: readonly CreditHoldRefund[] }): Promise<void> => {
      const taken = new Set(rows.map((entry) => entry.sourceEventId));
      if (params.refunds.some((refund) => taken.has(refund.sourceEventId))) {
        throw Object.assign(new Error('unique'), { sqlState: '23505' });
      }
      for (const { reservationId, sourceEventId, split } of params.refunds) {
        rows.push({
          ...row(
            reservationId,
            CreditLedgerKind.BUDGET_REFUND,
            split.grantMicroUsd,
            split.purchasedMicroUsd,
          ),
          sourceEventId,
        });
      }
    };

    beforeEach(() => {
      applyJobRefunds.mockImplementation(landOnce);
      holds = [
        { requestId: 'base', reservationId: 'r1' },
        { requestId: 'x1', reservationId: 'r2' },
      ];
      rows = [...settled('r1', 0n, 500n), ...settled('r2', 0n, 200n)];
    });

    it('returns the unused part once when two settlements read the charges in a different order', async () => {
      const forward = [...holds];
      const backward = [...holds].reverse();
      const ledger = {
        findHoldsByRequestIds: vi
          .fn()
          .mockResolvedValueOnce(forward)
          .mockResolvedValueOnce(backward),
        // Both read the ledger before either one wrote to it.
        findRowsByReservationIds: vi.fn().mockResolvedValue([...rows]),
      };
      const racing = new CreditJobRefundService(
        ledger as unknown as CreditLedgerRepository,
        {
          ensure: async () => ({ id: 'wallet-1' }),
          applyJobRefunds,
        } as unknown as CreditWalletService,
      );

      const results = await Promise.allSettled([
        racing.refund({ ...JOB, keepMicroUsd: 550n }),
        racing.refund({ ...JOB, keepMicroUsd: 550n }),
      ]);

      expect(back()).toBe(150n);
      expect(results.map((result) => result.status).sort()).toEqual(['fulfilled', 'rejected']);
    });

    it('plans the same rows whatever order the charges were read in', async () => {
      const paid = [...rows];
      await service.refund({ ...JOB, keepMicroUsd: 550n });
      rows = paid;
      holds.reverse();
      await service.refund({ ...JOB, keepMicroUsd: 550n });

      const [first, second] = applyJobRefunds.mock.calls.map(([params]) => params.refunds);
      expect(second).toEqual(first);
    });

    it('moves nothing more when it is repeated with a smaller kept part', async () => {
      await service.refund({ ...JOB, keepMicroUsd: 550n });

      await expect(service.refund({ ...JOB, keepMicroUsd: 300n })).resolves.toEqual({
        pending: false,
        refundedMicroUsd: 150,
      });
      expect(back()).toBe(150n);
    });

    it('keeps plan credit of every charge before it keeps any bought credit', async () => {
      rows = [...settled('r1', 0n, 500n), ...settled('r2', 200n, 0n)];

      await service.refund({ ...JOB, keepMicroUsd: 200n });

      expect(applyJobRefunds).toHaveBeenCalledWith(
        expect.objectContaining({
          refunds: [
            expect.objectContaining({
              reservationId: 'r1',
              split: { grantMicroUsd: 0n, purchasedMicroUsd: 500n },
            }),
          ],
        }),
      );
    });

    it('writes the key of the job on a batch over several charges', async () => {
      await service.refund({ ...JOB, keepMicroUsd: 100n });

      expect(
        applyJobRefunds.mock.calls[0]?.[0].refunds.map((refund) => refund.sourceEventId),
      ).toEqual([`job-refund:${BATCH}`, 'job-refund:r2']);
    });

    it('writes the key of the hold when one charge paid, as every earlier image does', async () => {
      rows = [
        row('r1', CreditLedgerKind.RESERVATION),
        row('r1', CreditLedgerKind.RESERVATION_RELEASE),
        ...settled('r2', 0n, 200n),
      ];

      await service.refund({ ...JOB, keepMicroUsd: 50n });

      expect(applyJobRefunds.mock.calls[0]?.[0].refunds).toEqual([
        {
          reservationId: 'r2',
          sourceEventId: 'job-refund:r2',
          split: { grantMicroUsd: 0n, purchasedMicroUsd: 150n },
        },
      ]);
    });

    it('moves nothing while one of the charges is still open', async () => {
      holds.push({ requestId: 'x2', reservationId: 'r3' });
      rows.push(row('r3', CreditLedgerKind.RESERVATION));

      await expect(service.refund({ ...JOB, keepMicroUsd: 100n })).resolves.toEqual({
        pending: true,
        refundedMicroUsd: 0,
      });
      expect(applyJobRefunds).not.toHaveBeenCalled();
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
