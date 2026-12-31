import { describe, expect, it, vi } from 'vitest';

import { type CreditMovementStep } from '../../types/credit.types';
import { CreditWalletRepository } from '../credit-wallet.repository';
import { prismaDouble } from '../../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';

const params = { userId: 'u1', periodKey: '2026-12', grantResetsAt: new Date('2027-01-01') };
const wallet = { id: 'w1', userId: 'u1' };
const unique = Object.assign(new Error('unique'), { sqlState: '23505' });

function build(upsert: ReturnType<typeof vi.fn>, findUnique: ReturnType<typeof vi.fn>) {
  const prisma = { userCreditWallet: { upsert, findUnique } };
  return new CreditWalletRepository(prismaDouble(prisma));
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

// The crash points of a settle or a release: the hold's state change and the wallet movement are one
// transaction, so whichever step breaks, the state change goes back with it. The fake database restores
// its snapshot when the transaction callback throws, exactly as Postgres rolls back.
describe('CreditWalletRepository.applyMovements with a gate', () => {
  type CrashPoint = 'wallet' | 'ledger' | null;
  const step = {
    walletUpdate: { reservedMicroUsd: { decrement: 5n } },
    ledger: { kind: 'RESERVATION_RELEASE' },
  } as unknown as CreditMovementStep;

  function buildDatabase(crashAt: CrashPoint) {
    const db = { holdState: 'RESERVED', walletUpdates: 0, ledgerRows: 0 };
    const row = { id: 'w1', grantMicroUsd: 1n, purchasedMicroUsd: 0n, reservedMicroUsd: 0n };
    const tx = {
      userCreditWallet: {
        update: vi.fn().mockImplementation(() => {
          if (crashAt === 'wallet') return Promise.reject(new Error('crash'));
          db.walletUpdates += 1;
          return Promise.resolve(row);
        }),
      },
      creditLedgerEntry: {
        create: vi.fn().mockImplementation(() => {
          if (crashAt === 'ledger') return Promise.reject(new Error('crash'));
          db.ledgerRows += 1;
          return Promise.resolve({});
        }),
      },
    };
    const prisma = {
      $transaction: async (work: (client: typeof tx) => Promise<unknown>) => {
        const snapshot = { ...db };
        try {
          return await work(tx);
        } catch (error) {
          Object.assign(db, snapshot);
          throw error;
        }
      },
    };
    const gate = vi.fn().mockImplementation(() => {
      if (db.holdState !== 'RESERVED') return Promise.resolve(0);
      db.holdState = 'FINALIZED';
      return Promise.resolve(1);
    });
    return { db, gate, repository: new CreditWalletRepository(prismaDouble(prisma)) };
  }

  it('marks the hold and moves the money together', async () => {
    const { db, gate, repository } = buildDatabase(null);
    await expect(repository.applyMovements('w1', [step], gate)).resolves.toMatchObject({
      id: 'w1',
    });
    expect(db).toEqual({ holdState: 'FINALIZED', walletUpdates: 1, ledgerRows: 1 });
  });

  it('crash while moving the wallet: the hold is still RESERVED, nothing was written', async () => {
    const { db, gate, repository } = buildDatabase('wallet');
    await expect(repository.applyMovements('w1', [step], gate)).rejects.toThrow('crash');
    expect(db).toEqual({ holdState: 'RESERVED', walletUpdates: 0, ledgerRows: 0 });
  });

  it('crash while writing the ledger row: the wallet move and the state change both go back', async () => {
    const { db, gate, repository } = buildDatabase('ledger');
    await expect(repository.applyMovements('w1', [step], gate)).rejects.toThrow('crash');
    expect(db).toEqual({ holdState: 'RESERVED', walletUpdates: 0, ledgerRows: 0 });
  });

  it('a retry after the crash settles the hold once', async () => {
    const crashed = buildDatabase('ledger');
    await expect(crashed.repository.applyMovements('w1', [step], crashed.gate)).rejects.toThrow();
    const retry = buildDatabase(null);
    await retry.repository.applyMovements('w1', [step], retry.gate);
    expect(retry.db.walletUpdates).toBe(1);
  });

  it('replay or race: a second run finds the hold already settled and writes nothing', async () => {
    const { db, gate, repository } = buildDatabase(null);
    await repository.applyMovements('w1', [step], gate);
    await expect(repository.applyMovements('w1', [step], gate)).resolves.toBeNull();
    expect(db).toEqual({ holdState: 'FINALIZED', walletUpdates: 1, ledgerRows: 1 });
  });

  it('without a gate it behaves as before', async () => {
    const { db, repository } = buildDatabase(null);
    await repository.applyMovements('w1', [step]);
    expect(db).toEqual({ holdState: 'RESERVED', walletUpdates: 1, ledgerRows: 1 });
  });
});
