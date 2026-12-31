import { RunLedgerRepository } from '../run-ledger.repository';
import { prismaDouble } from '../../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';

const NOW = new Date('2026-12-23T10:00:00.000Z');
const KEY = { userId: 'user-1', runId: 'run-1', targetKey: 'inst-1', toolName: 'send' };

function build() {
  const claims = {
    findFirst: vi.fn().mockResolvedValue(null),
    findMany: vi.fn().mockResolvedValue([]),
    createMany: vi.fn().mockResolvedValue({ count: 1 }),
    updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    deleteMany: vi.fn().mockResolvedValue({ count: 1 }),
  };
  return { claims, repository: new RunLedgerRepository(prismaDouble({ pluginRunClaim: claims })) };
}

describe('RunLedgerRepository', () => {
  it('insert skips duplicates and reports whether this call won the row', async () => {
    const { claims, repository } = build();
    const claim = {
      id: 'c1',
      ...KEY,
      ordinal: 0,
      ownerId: 'o',
      callId: 'x',
      expiresAt: NOW,
    } as never;

    await expect(repository.insert(claim)).resolves.toBe(true);
    expect(claims.createMany).toHaveBeenCalledWith(
      expect.objectContaining({ skipDuplicates: true }),
    );
    claims.createMany.mockResolvedValueOnce({ count: 0 });
    await expect(repository.insert(claim)).resolves.toBe(false);
  });

  it('every read of a claim names the user it belongs to', async () => {
    const { claims, repository } = build();
    await repository.findById('user-1', 'c1');
    await repository.findByOrdinal(KEY, 2);
    await repository.findLatest(KEY);

    expect(claims.findFirst).toHaveBeenNthCalledWith(1, { where: { id: 'c1', userId: 'user-1' } });
    expect(claims.findFirst).toHaveBeenNthCalledWith(2, { where: { ...KEY, ordinal: 2 } });
    expect(claims.findFirst).toHaveBeenNthCalledWith(3, {
      where: KEY,
      orderBy: { ordinal: 'desc' },
    });
  });

  it('settle and release only touch a claim that is still CLAIMED and report a lost race', async () => {
    const { claims, repository } = build();

    await repository.settle('user-1', 'c1', { outcome: 'OK' } as never, NOW);
    await repository.release('user-1', 'c1');
    expect(claims.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'c1', userId: 'user-1', state: 'CLAIMED' } }),
    );
    expect(claims.deleteMany).toHaveBeenCalledWith({
      where: { id: 'c1', userId: 'user-1', state: 'CLAIMED' },
    });
    claims.updateMany.mockResolvedValueOnce({ count: 0 });
    await expect(repository.settle('user-1', 'c1', { outcome: 'OK' } as never, NOW)).resolves.toBe(
      false,
    );
  });

  it('markUnknown settles a stale claim as unknown, never as a success', async () => {
    const { claims, repository } = build();

    await repository.markUnknown('user-1', 'c1', NOW);

    expect(claims.updateMany).toHaveBeenCalledWith({
      where: { id: 'c1', userId: 'user-1', state: 'CLAIMED' },
      data: { state: 'SETTLED', unknown: true, outcome: 'ERROR', settledAt: NOW },
    });
  });

  it('deleteExpiredRunTool removes only the rows of that run and tool that are expired at the caller now (N2)', async () => {
    const { claims, repository } = build();

    await repository.deleteExpiredRunTool(KEY, NOW);

    expect(claims.deleteMany).toHaveBeenCalledWith({ where: { ...KEY, expiresAt: { lte: NOW } } });
  });

  it('extendOwner only lengthens a still-live owner row, never revives an expired one (N2)', async () => {
    const { claims, repository } = build();
    const later = new Date(NOW.getTime() + 60_000);

    await repository.extendOwner('owner-hash', later, NOW);

    expect(claims.updateMany).toHaveBeenCalledWith({
      where: { ownerKey: 'owner-hash', expiresAt: { gt: NOW, lt: later } },
      data: { expiresAt: later },
    });
  });

  it('deleteExpired removes only rows past their time', async () => {
    const { claims, repository } = build();
    claims.deleteMany.mockResolvedValueOnce({ count: 2 });
    await expect(repository.deleteExpired(NOW)).resolves.toBe(2);
    expect(claims.deleteMany).toHaveBeenCalledWith({ where: { expiresAt: { lt: NOW } } });
  });

  it('deleteForUser removes one user only', async () => {
    const { claims, repository } = build();
    await repository.deleteForUser('user-1');
    expect(claims.deleteMany).toHaveBeenCalledWith({ where: { userId: 'user-1' } });
  });
});
