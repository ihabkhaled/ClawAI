import { describe, expect, it, vi } from 'vitest';

import { CreditWalletRepository } from '../credit-wallet.repository';

const params = { userId: 'u1', periodKey: '2026-12', grantResetsAt: new Date('2027-01-01') };
const wallet = { id: 'w1', userId: 'u1' };
const unique = Object.assign(new Error('unique'), { code: 'P2002' });

function build(upsert: ReturnType<typeof vi.fn>, findUnique: ReturnType<typeof vi.fn>) {
  const prisma = { userCreditWallet: { upsert, findUnique } };
  return new CreditWalletRepository(prisma as never);
}

describe('CreditWalletRepository.ensure', () => {
  it('returns the upserted wallet', async () => {
    const find = vi.fn();
    await expect(build(vi.fn().mockResolvedValue(wallet), find).ensure(params)).resolves.toBe(
      wallet,
    );
    expect(find).not.toHaveBeenCalled();
  });

  it('reads the winner row when a parallel first call took the unique key', async () => {
    const find = vi.fn().mockResolvedValue(wallet);
    await expect(build(vi.fn().mockRejectedValue(unique), find).ensure(params)).resolves.toBe(
      wallet,
    );
    expect(find).toHaveBeenCalledWith({ where: { userId: 'u1' } });
  });

  it('passes any other failure on, and a unique violation with no row to read', async () => {
    const boom = new Error('connection lost');
    await expect(build(vi.fn().mockRejectedValue(boom), vi.fn()).ensure(params)).rejects.toBe(boom);
    await expect(
      build(vi.fn().mockRejectedValue(unique), vi.fn().mockResolvedValue(null)).ensure(params),
    ).rejects.toBe(unique);
  });
});
