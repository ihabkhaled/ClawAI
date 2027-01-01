import { vi } from 'vitest';
import { SettingChangeAction } from '@claw/shared-settings';

import { TunableSettingsRepository } from '../tunable-settings.repository';
import { prismaDouble } from '../../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';

const NOW = new Date('2026-12-12T10:00:00.000Z');

function row(overrides: Record<string, unknown> = {}) {
  return {
    id: 'row-1',
    key: 'auth.githubReadTimeoutMs',
    value: '8000',
    version: 1,
    defaultHash: 'abcdabcdabcdabcd',
    updatedAt: NOW,
    updatedByUserId: 'admin-1',
    ...overrides,
  };
}

function build() {
  const tunableSetting = {
    findMany: vi.fn().mockResolvedValue([row()]),
    findUnique: vi.fn().mockResolvedValue(row()),
    createMany: vi.fn().mockResolvedValue({ count: 1 }),
    updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    deleteMany: vi.fn().mockResolvedValue({ count: 1 }),
  };
  const tunableSettingHistory = {
    findMany: vi.fn().mockResolvedValue([]),
    create: vi.fn().mockResolvedValue({}),
    aggregate: vi.fn().mockResolvedValue({ _max: { version: null } }),
  };
  const client = { tunableSetting, tunableSettingHistory };
  const prisma = {
    ...client,
    $executeRaw: vi.fn().mockResolvedValue(1),
    $transaction: vi.fn(async (work: (tx: typeof client) => unknown) => work(client)),
  };
  return { repository: new TunableSettingsRepository(prismaDouble(prisma)), prisma, ...client };
}

describe('TunableSettingsRepository', () => {
  it('lists rows as the shared package reads them (updatedBy, defaultHash, version)', async () => {
    const { repository } = build();
    await expect(repository.list()).resolves.toEqual([
      {
        key: 'auth.githubReadTimeoutMs',
        value: '8000',
        version: 1,
        updatedAt: NOW,
        updatedBy: 'admin-1',
        defaultHash: 'abcdabcdabcdabcd',
      },
    ]);
  });

  it('finds one row or null', async () => {
    const { repository, tunableSetting } = build();
    await expect(repository.find('auth.githubReadTimeoutMs')).resolves.toMatchObject({
      version: 1,
    });
    tunableSetting.findUnique.mockResolvedValue(null);
    await expect(repository.find('auth.none')).resolves.toBeNull();
  });

  it('maps history newest first, naming a deleted account as such', async () => {
    const { repository, tunableSettingHistory } = build();
    tunableSettingHistory.findMany.mockResolvedValue([
      {
        key: 'auth.githubReadTimeoutMs',
        action: 'reset',
        oldValue: '3000',
        newValue: null,
        version: 2,
        reason: 'back to default',
        actorUserId: null,
        createdAt: NOW,
      },
      {
        key: 'auth.githubReadTimeoutMs',
        action: 'something-odd',
        oldValue: null,
        newValue: '3000',
        version: 2,
        reason: 'first',
        actorUserId: 'admin-1',
        createdAt: NOW,
      },
    ]);

    const entries = await repository.history('auth.githubReadTimeoutMs', 10);

    expect(tunableSettingHistory.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { key: 'auth.githubReadTimeoutMs' }, take: 10 }),
    );
    expect(entries[0]).toMatchObject({
      action: SettingChangeAction.Reset,
      actor: 'deleted-account',
      createdAt: NOW.toISOString(),
    });
    expect(entries[1]?.action).toBe(SettingChangeAction.Update);
  });

  describe('transaction compare-and-set', () => {
    it('inserts at version 1 when the caller saw no row', async () => {
      const { repository, tunableSetting } = build();
      const saved = await repository.transaction((tx) =>
        tx.upsertWithVersion({
          key: 'auth.githubReadTimeoutMs',
          value: '3000',
          expectedVersion: 0,
          actor: 'admin-1',
          defaultHash: 'h',
        }),
      );
      expect(saved?.version).toBe(1);
      expect(tunableSetting.createMany).toHaveBeenCalledWith({
        data: [expect.objectContaining({ version: 1, value: '3000', updatedByUserId: 'admin-1' })],
        skipDuplicates: true,
      });
    });

    it('re-creates a reset key above every version its history held, so an old page cannot match it', async () => {
      const { repository, tunableSetting, tunableSettingHistory } = build();
      tunableSettingHistory.aggregate.mockResolvedValue({ _max: { version: 2 } });
      tunableSetting.findUnique.mockResolvedValue(row({ version: 3 }));
      const saved = await repository.transaction((tx) =>
        tx.upsertWithVersion({
          key: 'auth.githubReadTimeoutMs',
          value: '3000',
          expectedVersion: 0,
          actor: 'admin-1',
          defaultHash: 'h',
        }),
      );
      expect(tunableSettingHistory.aggregate).toHaveBeenCalledWith({
        where: { key: 'auth.githubReadTimeoutMs' },
        _max: { version: true },
      });
      expect(tunableSetting.createMany).toHaveBeenCalledWith({
        data: [expect.objectContaining({ version: 3 })],
        skipDuplicates: true,
      });
      expect(saved?.version).toBe(3);
    });

    it('answers null when a concurrent first write already holds the key (nothing inserted)', async () => {
      const { repository, tunableSetting } = build();
      tunableSetting.createMany.mockResolvedValue({ count: 0 });
      await expect(
        repository.transaction((tx) =>
          tx.upsertWithVersion({
            key: 'k',
            value: '1',
            expectedVersion: 0,
            actor: 'a',
            defaultHash: 'h',
          }),
        ),
      ).resolves.toBeNull();
    });

    it('lets any database error through', async () => {
      const { repository, tunableSetting } = build();
      tunableSetting.createMany.mockRejectedValue(new Error('connection reset'));
      await expect(
        repository.transaction((tx) =>
          tx.upsertWithVersion({
            key: 'k',
            value: '1',
            expectedVersion: 0,
            actor: 'a',
            defaultHash: 'h',
          }),
        ),
      ).rejects.toThrow('connection reset');
    });

    it('updates only the row still on the version the caller read, and bumps it by one', async () => {
      const { repository, tunableSetting } = build();
      await repository.transaction((tx) =>
        tx.upsertWithVersion({
          key: 'auth.githubReadTimeoutMs',
          value: '3000',
          expectedVersion: 3,
          actor: 'admin-1',
          defaultHash: 'h',
        }),
      );
      expect(tunableSetting.updateMany).toHaveBeenCalledWith({
        where: { key: 'auth.githubReadTimeoutMs', version: 3 },
        data: { value: '3000', version: 4, updatedByUserId: 'admin-1' },
      });
    });

    it('answers null when the version moved on (nothing updated)', async () => {
      const { repository, tunableSetting } = build();
      tunableSetting.updateMany.mockResolvedValue({ count: 0 });
      await expect(
        repository.transaction((tx) =>
          tx.upsertWithVersion({
            key: 'k',
            value: '1',
            expectedVersion: 9,
            actor: 'a',
            defaultHash: 'h',
          }),
        ),
      ).resolves.toBeNull();
    });

    it('deletes only on the expected version and reports whether it did', async () => {
      const { repository, tunableSetting } = build();
      await expect(repository.transaction((tx) => tx.delete('k', 2))).resolves.toBe(true);
      expect(tunableSetting.deleteMany).toHaveBeenCalledWith({ where: { key: 'k', version: 2 } });
      tunableSetting.deleteMany.mockResolvedValue({ count: 0 });
      await expect(repository.transaction((tx) => tx.delete('k', 2))).resolves.toBe(false);
    });

    it('appends the history row with the actor as the account link', async () => {
      const { repository, tunableSettingHistory } = build();
      await repository.transaction((tx) =>
        tx.appendHistory({
          key: 'k',
          action: SettingChangeAction.Update,
          version: 2,
          oldValue: '1',
          newValue: '2',
          reason: 'why',
          actor: 'admin-1',
        }),
      );
      expect(tunableSettingHistory.create).toHaveBeenCalledWith({
        data: {
          key: 'k',
          action: 'update',
          oldValue: '1',
          newValue: '2',
          version: 2,
          reason: 'why',
          actorUserId: 'admin-1',
        },
      });
    });
  });

  describe('insertDefaults', () => {
    it('writes each row with INSERT ... ON CONFLICT DO NOTHING, never an upsert', async () => {
      const { repository, prisma } = build();

      const inserted = await repository.insertDefaults([
        { key: 'auth.a', value: '1', defaultHash: 'h1' },
        { key: 'auth.b', value: '2', defaultHash: 'h2' },
      ]);

      expect(inserted).toBe(2);
      expect(prisma.$executeRaw).toHaveBeenCalledTimes(2);
      const [strings, ...values] = prisma.$executeRaw.mock.calls[0] as unknown as [
        string[],
        ...unknown[],
      ];
      const sql = strings.join('?');
      expect(sql).toContain('INSERT INTO "tunable_settings"');
      expect(sql).toContain('ON CONFLICT ("key") DO NOTHING');
      expect(sql).not.toMatch(/DO UPDATE/iu);
      expect(sql).toContain('MAX("version") FROM "tunable_setting_history"');
      expect(values).toEqual([expect.any(String), 'auth.a', '1', 'auth.a', 'h1']);
    });

    it('counts only what this call really inserted (a row that already existed adds 0)', async () => {
      const { repository, prisma } = build();
      prisma.$executeRaw.mockResolvedValueOnce(0).mockResolvedValueOnce(1);
      await expect(
        repository.insertDefaults([
          { key: 'auth.a', value: '1', defaultHash: 'h1' },
          { key: 'auth.b', value: '2', defaultHash: 'h2' },
        ]),
      ).resolves.toBe(1);
    });
  });
});
