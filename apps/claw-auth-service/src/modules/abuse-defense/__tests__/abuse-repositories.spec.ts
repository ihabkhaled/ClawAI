import { vi } from 'vitest';

import { prismaDouble } from '../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';
import { AbuseSignalCode } from '../enums/abuse-signal-code.enum';
import { BannedDeviceHashKind } from '../enums/banned-device-hash-kind.enum';
import { DeviceMarkReason } from '../enums/device-mark-reason.enum';
import { AbuseSignalRepository } from '../repositories/abuse-signal.repository';
import { AbuseSuspensionRepository } from '../repositories/abuse-suspension.repository';
import { BannedDeviceRepository } from '../repositories/banned-device.repository';

const NOW = new Date('2026-11-28T10:00:00.000Z');

describe('AbuseSuspensionRepository', () => {
  const endsAt = new Date(NOW.getTime() + 3_600_000);
  const applyInput = {
    userId: 'user-1',
    level: 1,
    reasonCode: AbuseSignalCode.RATE_LIMIT_TRIPPED,
    evidence: { [AbuseSignalCode.RATE_LIMIT_TRIPPED]: 312 },
    startedAt: NOW,
    endsAt,
    banReason: 'AUTO_ABUSE:RATE_LIMIT_TRIPPED',
  };

  /** A repository whose interactive transaction runs the callback against `tx`. */
  function repositoryWith(updatedCount: number): {
    repository: AbuseSuspensionRepository;
    updateMany: ReturnType<typeof vi.fn>;
    create: ReturnType<typeof vi.fn>;
  } {
    const updateMany = vi.fn().mockResolvedValue({ count: updatedCount });
    const create = vi.fn().mockResolvedValue({ id: 'suspension-1' });
    const repository = new AbuseSuspensionRepository(
      prismaDouble({
        user: { updateMany },
        abuseSuspension: { create },
        $transaction: vi.fn((work: () => Promise<unknown>) => work()),
      }),
    );
    return { repository, updateMany, create };
  }

  it('writes the ban columns and the audit row in ONE transaction, with no admin actor', async () => {
    const { repository, updateMany, create } = repositoryWith(1);

    await expect(repository.apply(applyInput)).resolves.toEqual({ id: 'suspension-1' });

    expect(updateMany).toHaveBeenCalledWith({
      where: { id: 'user-1', OR: [{ bannedAt: null }, { bannedUntil: { lte: NOW } }] },
      data: {
        bannedAt: NOW,
        bannedUntil: endsAt,
        banReason: 'AUTO_ABUSE:RATE_LIMIT_TRIPPED',
        bannedByUserId: null,
      },
    });
    expect(create).toHaveBeenCalledWith({
      data: expect.objectContaining({ userId: 'user-1', level: 1, startedAt: NOW, endsAt }),
    });
  });

  it('never downgrades a ban set after the caller checked (lifetime or longer admin ban)', async () => {
    const { repository, create } = repositoryWith(0);

    await expect(repository.apply(applyInput)).resolves.toBeNull();
    expect(create).not.toHaveBeenCalled();
  });

  it('counts only suspensions inside the window that nobody lifted', async () => {
    const count = vi.fn().mockResolvedValue(2);
    const repository = new AbuseSuspensionRepository(
      prismaDouble({
        abuseSuspension: { count },
      }),
    );
    const since = new Date('2026-10-29T10:00:00.000Z');
    await expect(repository.countLiveSince('user-1', since)).resolves.toBe(2);
    expect(count).toHaveBeenCalledWith({
      where: { userId: 'user-1', startedAt: { gte: since }, liftedAt: null },
    });
  });

  it.each([
    [1, true],
    [0, false],
  ])('lifts the ban one attack block started (%i row)', async (count, expected) => {
    const suspensions = vi.fn().mockResolvedValue({ count });
    const users = vi.fn().mockResolvedValue({ count: 1 });
    const repository = new AbuseSuspensionRepository(
      prismaDouble({
        user: { updateMany: users },
        abuseSuspension: { updateMany: suspensions },
        $transaction: vi.fn((work: () => Promise<unknown>) => work()),
      }),
    );
    const ban = { userId: 'user-1', startedFrom: NOW, startedTo: endsAt };

    await expect(repository.liftAttackBan(ban, 'admin-1', NOW)).resolves.toBe(expected);

    expect(suspensions).toHaveBeenCalledWith({
      where: {
        userId: 'user-1',
        reasonCode: 'ATTACK_BLOCK',
        liftedAt: null,
        endsAt: { gt: NOW },
        startedAt: { gte: NOW, lte: endsAt },
      },
      data: { liftedAt: NOW, liftedByUserId: 'admin-1' },
    });
    expect(users).toHaveBeenCalledTimes(expected ? 1 : 0);
    if (expected) {
      // Only its own automatic ban: one an administrator set later stays.
      expect(users.mock.calls[0]?.[0]).toMatchObject({
        where: { id: 'user-1', bannedByUserId: null, banReason: 'AUTO_ABUSE:ATTACK_BLOCK' },
      });
    }
  });

  it('knows whether any attack ban still runs', async () => {
    const count = vi.fn().mockResolvedValue(1);
    const repository = new AbuseSuspensionRepository(
      prismaDouble({
        abuseSuspension: { count },
      }),
    );
    await expect(repository.hasLiveAttackBan('user-1', NOW)).resolves.toBe(true);
    expect(count).toHaveBeenCalledWith({
      where: {
        userId: 'user-1',
        reasonCode: 'ATTACK_BLOCK',
        liftedAt: null,
        endsAt: { gt: NOW },
      },
    });
  });

  it('lifts only what is still running, naming the administrator', async () => {
    const updateMany = vi.fn().mockResolvedValue({ count: 1 });
    const repository = new AbuseSuspensionRepository(
      prismaDouble({
        abuseSuspension: { updateMany },
      }),
    );
    await expect(repository.liftActive('user-1', 'admin-1', NOW)).resolves.toBe(1);
    expect(updateMany).toHaveBeenCalledWith({
      where: { userId: 'user-1', liftedAt: null, endsAt: { gt: NOW } },
      data: { liftedAt: NOW, liftedByUserId: 'admin-1' },
    });
  });
});

describe('BannedDeviceRepository', () => {
  it('marks idempotently and re-activates a mark an administrator lifted before', async () => {
    const createMany = vi.fn().mockResolvedValue({ count: 0 });
    const updateMany = vi.fn().mockResolvedValue({ count: 1 });
    const transaction = vi.fn((work: () => Promise<unknown>) => work());
    const repository = new BannedDeviceRepository(
      prismaDouble({
        bannedDeviceMark: { createMany, updateMany },
        $transaction: transaction,
      }),
    );

    await repository.markMany([
      {
        kind: BannedDeviceHashKind.FINGERPRINT,
        value: 'fp-1',
        sourceUserId: 'user-9',
        reason: DeviceMarkReason.ADMIN_LIFETIME_BAN,
      },
    ]);

    expect(createMany).toHaveBeenCalledWith({
      data: [
        {
          hashKind: 'FINGERPRINT',
          hashValue: 'fp-1',
          sourceUserId: 'user-9',
          reasonCode: 'ADMIN_LIFETIME_BAN',
          expiresAt: null,
        },
      ],
      skipDuplicates: true,
    });
    expect(updateMany).toHaveBeenCalledWith({
      where: {
        hashKind: 'FINGERPRINT',
        hashValue: 'fp-1',
        sourceUserId: 'user-9',
        reasonCode: 'ADMIN_LIFETIME_BAN',
        OR: [{ liftedAt: { not: null } }, { expiresAt: { not: null } }],
      },
      data: { liftedAt: null, expiresAt: null },
    });
    // Both writes run inside the one transaction, the insert first.
    expect(transaction).toHaveBeenCalledTimes(1);
    expect(createMany.mock.invocationCallOrder[0]).toBeLessThan(
      updateMany.mock.invocationCallOrder[0] ?? 0,
    );
  });

  it('counts attack blocks only, and never an expired one', async () => {
    const count = vi.fn().mockResolvedValue(1);
    const repository = new BannedDeviceRepository(
      prismaDouble({
        bannedDeviceMark: { count },
      }),
    );
    await repository.countActiveAttackBlocks({ fingerprintHash: 'fp', deviceIdHash: 'did' });
    expect(count.mock.calls[0]?.[0]).toMatchObject({
      where: {
        reasonCode: 'ATTACK_BLOCK',
        OR: [{ expiresAt: null }, { expiresAt: { gt: expect.any(Date) } }],
        AND: [{ OR: expect.any(Array) }],
      },
    });
  });

  it('lifts attack marks only, never a lifetime mark', async () => {
    const updateMany = vi.fn().mockResolvedValue({ count: 2 });
    const repository = new BannedDeviceRepository(
      prismaDouble({
        bannedDeviceMark: { updateMany },
      }),
    );
    await expect(repository.liftAttackMarks('user-9', NOW)).resolves.toBe(2);
    expect(updateMany).toHaveBeenCalledWith({
      where: { sourceUserId: 'user-9', reasonCode: 'ATTACK_BLOCK', liftedAt: null },
      data: { liftedAt: NOW },
    });
  });

  it.each([
    [[{ blocked: true }], true],
    [[{ blocked: false }], false],
    [[], false],
  ])('reads the device-less answer %j as %s', async (rows, expected) => {
    const queryRaw = vi.fn().mockResolvedValue(rows);
    const repository = new BannedDeviceRepository(
      prismaDouble({
        $queryRaw: queryRaw,
      }),
    );
    const origin = { userId: 'user-9', ip: '198.51.100.4' };
    await expect(repository.hasAttackBlockBehind(origin, NOW)).resolves.toBe(expected);
    // Bound parameters, never text in the statement.
    const bound = (queryRaw.mock.calls[0]?.slice(1) ?? []).map(
      (value: unknown) => (value as { value?: unknown }).value ?? value,
    );
    expect(bound).toEqual(expect.arrayContaining(['user-9', '198.51.100.4', NOW]));
  });

  it('writes nothing for an empty list', async () => {
    const transaction = vi.fn();
    await new BannedDeviceRepository(
      prismaDouble({
        $transaction: transaction,
      }),
    ).markMany([]);
    expect(transaction).not.toHaveBeenCalled();
  });

  it('matches either hash of a device, among ACTIVE marks only', async () => {
    const count = vi.fn().mockResolvedValue(1);
    const repository = new BannedDeviceRepository(
      prismaDouble({
        bannedDeviceMark: { count },
      }),
    );
    await repository.countActiveFor({ fingerprintHash: 'fp', deviceIdHash: 'did' });
    expect(count).toHaveBeenCalledWith({
      where: {
        liftedAt: null,
        OR: [{ expiresAt: null }, { expiresAt: { gt: expect.any(Date) } }],
        AND: [
          {
            OR: [
              { hashKind: 'FINGERPRINT', hashValue: 'fp' },
              { hashKind: 'DEVICE_ID', hashValue: 'did' },
            ],
          },
        ],
      },
    });
  });

  it('can ignore the marks one account itself caused', async () => {
    const count = vi.fn().mockResolvedValue(0);
    const repository = new BannedDeviceRepository(
      prismaDouble({
        bannedDeviceMark: { count },
      }),
    );
    await repository.countActiveFor({ fingerprintHash: 'fp', deviceIdHash: 'did' }, 'user-9');
    expect(count.mock.calls[0]?.[0]).toMatchObject({
      where: { liftedAt: null, sourceUserId: { not: 'user-9' } },
    });
  });

  it('lifts the marks of one source account that are still active', async () => {
    const updateMany = vi.fn().mockResolvedValue({ count: 3 });
    const repository = new BannedDeviceRepository(
      prismaDouble({
        bannedDeviceMark: { updateMany },
      }),
    );
    await expect(repository.liftBySource('user-9', NOW)).resolves.toBe(3);
    expect(updateMany).toHaveBeenCalledWith({
      where: { sourceUserId: 'user-9', liftedAt: null },
      data: { liftedAt: NOW },
    });
  });
});

describe('AbuseSignalRepository', () => {
  it('SETS the bucket count (a snapshot of the Redis window), keyed on account, code and minute', async () => {
    const upsert = vi.fn().mockResolvedValue({});
    const repository = new AbuseSignalRepository(
      prismaDouble({
        abuseSignal: { upsert },
      }),
    );
    await repository.upsertBucket({
      userId: 'user-1',
      code: AbuseSignalCode.FORBIDDEN_PROBE,
      source: 'auth.http',
      count: 7,
      counted: true,
      bucketStart: NOW,
    });
    expect(upsert).toHaveBeenCalledWith({
      where: { userId: 'user-1', code: 'FORBIDDEN_PROBE', bucketStart: NOW },
      create: {
        userId: 'user-1',
        code: 'FORBIDDEN_PROBE',
        source: 'auth.http',
        count: 7,
        counted: true,
        bucketStart: NOW,
      },
      update: { count: 7, source: 'auth.http' },
    });
  });

  it('totals one code for an account, 0 when there is none', async () => {
    const aggregate = vi
      .fn()
      .mockResolvedValueOnce({ _sum: { count: 12 } })
      .mockResolvedValueOnce({ _sum: { count: null } });
    const repository = new AbuseSignalRepository(
      prismaDouble({
        abuseSignal: { aggregate },
      }),
    );
    await expect(repository.totalFor('user-1', AbuseSignalCode.TOKEN_REUSE)).resolves.toBe(12);
    await expect(repository.totalFor('user-1', AbuseSignalCode.TOKEN_REUSE)).resolves.toBe(0);
  });

  describe('deleteOlderThan', () => {
    const cutoff = new Date('2026-08-30T10:00:00.000Z');

    it('reads a bounded, oldest-first page of expired ids and deletes exactly those', async () => {
      const findMany = vi.fn().mockResolvedValue([{ id: 'a' }, { id: 'b' }]);
      const deleteMany = vi.fn().mockResolvedValue({ count: 2 });
      const repository = new AbuseSignalRepository(
        prismaDouble({
          abuseSignal: { findMany, deleteMany },
        }),
      );

      await expect(repository.deleteOlderThan(cutoff, 1000)).resolves.toBe(2);

      expect(findMany).toHaveBeenCalledWith({
        where: { createdAt: { lt: cutoff } },
        orderBy: { createdAt: 'asc' },
        take: 1000,
        select: { id: true },
      });
      expect(deleteMany).toHaveBeenCalledWith({ where: { id: { in: ['a', 'b'] } } });
    });

    it('never runs a delete when nothing has expired', async () => {
      const deleteMany = vi.fn();
      const repository = new AbuseSignalRepository(
        prismaDouble({
          abuseSignal: { findMany: vi.fn().mockResolvedValue([]), deleteMany },
        }),
      );
      await expect(repository.deleteOlderThan(cutoff, 1000)).resolves.toBe(0);
      expect(deleteMany).not.toHaveBeenCalled();
    });
  });

  it('lists the newest buckets first, bounded', async () => {
    const findMany = vi.fn().mockResolvedValue([]);
    const repository = new AbuseSignalRepository(
      prismaDouble({
        abuseSignal: { findMany },
      }),
    );
    await repository.listRecent('user-1');
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId: 'user-1' },
        orderBy: { bucketStart: 'desc' },
        take: 50,
      }),
    );
  });
});
