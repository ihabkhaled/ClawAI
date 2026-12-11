// A job that delivered no clip is refunded in full, once, however often the pass runs and whatever
// fails in between (ADR-280). The row itself is written by a database trigger (proven on Postgres in
// highlight-refund-and-edit.pg.spec.ts).

import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { HighlightJobRefund } from '../../../../generated/prisma';
import type { HighlightAuthRefundClient } from '../clients/highlight-auth-refund.client';
import type { HighlightRefundRepository } from '../repositories/highlight-refund.repository';
import { HighlightRefundService } from '../services/highlight-refund.service';
import type { HighlightRefundProgress } from '../types/highlight-refund.types';

const MINUTE = 60_000;
const failedAt = new Date('2026-12-11T10:00:00Z');
const at = (minutes: number): Date => new Date(failedAt.getTime() + minutes * MINUTE);

let row: HighlightJobRefund;
const cancelOwed = vi.fn(async () => {});
const refund = vi.fn<HighlightAuthRefundClient['refund']>();
const repository = {
  findDue: async (now: Date) =>
    row.completedAt === null && row.nextAttemptAt <= now ? [{ ...row }] : [],
  claim: async (_row: HighlightJobRefund, retryAt: Date) => {
    row = { ...row, nextAttemptAt: retryAt, attempts: row.attempts + 1 };
    return true;
  },
  cancelOwed,
  save: async (_jobId: string, progress: HighlightRefundProgress) => {
    row = { ...row, ...progress };
  },
};
const service = new HighlightRefundService(
  repository as unknown as HighlightRefundRepository,
  { refund } as unknown as HighlightAuthRefundClient,
);

beforeEach(() => {
  vi.clearAllMocks();
  row = {
    jobId: 'job1',
    userId: 'user1',
    jobCreatedAt: at(-30),
    holds: [
      { kind: 'FIXED', reservationKey: 'hl:job1:analysis:0-600' },
      { kind: 'MODEL', reservationKey: 'hlm:job1:pick' },
    ],
    refundedMicroUsd: null,
    attempts: 0,
    nextAttemptAt: failedAt,
    completedAt: null,
    createdAt: failedAt,
  };
});

describe('a refund of a job that delivered nothing', () => {
  it('cancels what is still owed, then returns what was paid under every hold id', async () => {
    refund.mockResolvedValue({ pending: false, refundedMicroUsd: 500 });

    await service.tick(at(1));

    const ids = ['hl:job1:analysis:0-600', 'hlm:job1:pick', 'hlm:job1:pick:repair'];
    expect(cancelOwed).toHaveBeenCalledWith(ids);
    expect(cancelOwed.mock.invocationCallOrder[0]).toBeLessThan(
      refund.mock.invocationCallOrder[0] ?? 0,
    );
    expect(refund).toHaveBeenCalledWith('user1', at(-90), ids);
    expect(row.refundedMicroUsd).toBe(500n);
    expect(row.completedAt).toBeNull();
    expect(row.nextAttemptAt).toEqual(at(20));
  });

  it('looks once more after the settle window, then closes for good', async () => {
    refund.mockResolvedValue({ pending: false, refundedMicroUsd: 500 });
    await service.tick(at(1));

    await service.tick(at(21));
    await service.tick(at(200));

    expect(refund).toHaveBeenCalledTimes(2);
    expect(row.completedAt).toEqual(at(21));
    expect(row.refundedMicroUsd).toBe(500n);
  });

  it.each([null, { pending: true, refundedMicroUsd: 0 }])(
    'keeps trying while auth cannot finish (%o)',
    async (reply) => {
      refund.mockResolvedValue(reply);
      await service.tick(at(1));
      expect(row.refundedMicroUsd).toBeNull();
      expect(row.completedAt).toBeNull();

      refund.mockResolvedValue({ pending: false, refundedMicroUsd: 500 });
      await service.tick(at(40));

      expect(row.refundedMicroUsd).toBe(500n);
      expect(row.completedAt).toEqual(at(40));
    },
  );

  it('closes a job that never took money without asking auth', async () => {
    row = { ...row, holds: [] };

    await service.tick(at(1));

    expect(refund).not.toHaveBeenCalled();
    expect(row.refundedMicroUsd).toBe(0n);
    expect(row.completedAt).toEqual(at(1));
  });
});
