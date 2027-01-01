import { describe, expect, it, vi } from 'vitest';

import { type TokenCallCharge } from '../../../../generated/prisma';
import { TokenCallChargeRepository } from '../token-call-charge.repository';
import { prismaDouble } from '../../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';

const CHARGE = {
  id: 'c1',
  userId: 'u1',
  chargeId: 'filetry:m1:0:a',
  inputTokens: 1_000,
  outputTokens: 69,
  totalTokens: 1_069,
  ledgerDate: '2026-12-23',
  dayKey: '2026-12-23',
  weekKey: '2026-W52',
  monthKey: '2026-12',
  createdAt: new Date(),
  refundedAt: null,
} as TokenCallCharge;

function build(claimed: number) {
  const updateMany = vi.fn().mockResolvedValue({ count: claimed });
  const executeRaw = vi.fn().mockResolvedValue(1);
  const transaction = { tokenCallCharge: { updateMany }, $executeRaw: executeRaw };
  const prisma = {
    $transaction: async (work: (tx: typeof transaction) => unknown) => work(transaction),
    tokenCallCharge: { findMany: vi.fn().mockResolvedValue([CHARGE]) },
  };
  return {
    repository: new TokenCallChargeRepository(prismaDouble(prisma)),
    updateMany,
    executeRaw,
    prisma,
  };
}

describe('TokenCallChargeRepository', () => {
  it('finds the calls of one user by the prefix of the try, never another user', async () => {
    const { repository, prisma } = build(1);

    await repository.findByPrefix('u1', 'filetry:m1:0:');

    expect(prisma.tokenCallCharge.findMany).toHaveBeenCalledWith({
      where: { userId: 'u1', chargeId: { startsWith: 'filetry:m1:0:' } },
      orderBy: { createdAt: 'asc' },
    });
  });

  it('claims the charge and takes its tokens off the ledger of its own day, in one step', async () => {
    const { repository, updateMany, executeRaw } = build(1);
    const at = new Date('2026-12-23T12:00:00Z');

    await expect(repository.refund(CHARGE, at)).resolves.toEqual({ refunded: true });

    expect(updateMany).toHaveBeenCalledWith({
      where: { id: 'c1', userId: 'u1', refundedAt: null },
      data: { refundedAt: at },
    });
    const [strings, ...values] = executeRaw.mock.calls[0] as [string[], ...unknown[]];
    expect(strings.join('?')).toContain('GREATEST(total_tokens -');
    expect(strings.join('?')).toContain('refunded_tokens = refunded_tokens +');
    expect(values).toEqual(expect.arrayContaining([1_000, 69, 1_069, 'u1', '2026-12-23']));
  });

  it('moves nothing when the charge was refunded before', async () => {
    const { repository, executeRaw } = build(0);

    await expect(repository.refund(CHARGE, new Date())).resolves.toEqual({ refunded: false });
    expect(executeRaw).not.toHaveBeenCalled();
  });
});
