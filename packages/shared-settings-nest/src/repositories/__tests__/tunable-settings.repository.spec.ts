import { SettingChangeAction } from '@claw/shared-settings';

import { buildFakePrisma, NOW, row } from '../../__tests__/support/fake-prisma.helper';
import { TunableSettingsRepository } from '../tunable-settings.repository';

function build() {
  const fake = buildFakePrisma();
  return { repository: new TunableSettingsRepository(fake.prisma), ...fake };
}

const INPUT = {
  key: 'demo.limit',
  value: '3',
  expectedVersion: 0,
  actor: 'admin-1',
  defaultHash: 'h',
};

describe('TunableSettingsRepository', () => {
  it('lists rows as the shared package reads them (updatedBy, defaultHash, version)', async () => {
    const { repository, tunableSetting } = build();
    await expect(repository.list()).resolves.toEqual([
      {
        key: 'demo.limit',
        value: '8',
        version: 1,
        updatedAt: NOW,
        updatedBy: 'admin-1',
        defaultHash: 'abcdabcdabcdabcd',
      },
    ]);
    expect(tunableSetting.findMany).toHaveBeenCalledWith({ orderBy: { key: 'asc' } });
  });

  it('finds one row or null', async () => {
    const { repository, tunableSetting } = build();
    await expect(repository.find('demo.limit')).resolves.toMatchObject({ version: 1 });
    tunableSetting.findUnique.mockResolvedValue(null);
    await expect(repository.find('demo.none')).resolves.toBeNull();
  });

  it('maps history newest first, naming a deleted account as such', async () => {
    const { repository, tunableSettingHistory } = build();
    tunableSettingHistory.findMany.mockResolvedValue([
      {
        key: 'demo.limit',
        action: 'reset',
        oldValue: '3',
        newValue: null,
        version: 2,
        reason: 'back to default',
        actorUserId: null,
        createdAt: NOW,
      },
      {
        key: 'demo.limit',
        action: 'something-odd',
        oldValue: null,
        newValue: '3',
        version: 2,
        reason: 'first',
        actorUserId: 'admin-1',
        createdAt: NOW,
      },
    ]);

    const entries = await repository.history('demo.limit', 10);

    expect(tunableSettingHistory.findMany).toHaveBeenCalledWith({
      where: { key: 'demo.limit' },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 10,
    });
    expect(entries[0]).toMatchObject({
      action: SettingChangeAction.Reset,
      actor: 'deleted-account',
      createdAt: NOW.toISOString(),
    });
    expect(entries[1]?.action).toBe(SettingChangeAction.Update);
  });

  describe('transaction compare-and-set', () => {
    it('inserts at version 1 when the caller saw no row and the history is empty', async () => {
      const { repository, tunableSetting } = build();
      const saved = await repository.transaction((tx) => tx.upsertWithVersion(INPUT));
      expect(saved?.version).toBe(1);
      expect(tunableSetting.createMany).toHaveBeenCalledWith({
        data: [
          {
            key: 'demo.limit',
            value: '3',
            version: 1,
            defaultHash: 'h',
            updatedByUserId: 'admin-1',
          },
        ],
        skipDuplicates: true,
      });
    });

    it('re-creates a reset key above every version its history held, so the version never goes backwards', async () => {
      const { repository, tunableSetting, tunableSettingHistory } = build();
      tunableSettingHistory.aggregate.mockResolvedValue({ _max: { version: 6 } });
      tunableSetting.findUnique.mockResolvedValue(row({ version: 7 }));

      const saved = await repository.transaction((tx) => tx.upsertWithVersion(INPUT));

      expect(tunableSettingHistory.aggregate).toHaveBeenCalledWith({
        where: { key: 'demo.limit' },
        _max: { version: true },
      });
      expect(tunableSetting.createMany).toHaveBeenCalledWith({
        data: [expect.objectContaining({ version: 7 })],
        skipDuplicates: true,
      });
      expect(saved?.version).toBe(7);
    });

    it('answers null when a concurrent first write already holds the key (nothing inserted)', async () => {
      const { repository, tunableSetting } = build();
      tunableSetting.createMany.mockResolvedValue({ count: 0 });
      await expect(repository.transaction((tx) => tx.upsertWithVersion(INPUT))).resolves.toBeNull();
    });

    it('updates only the version the caller read and stores the next one', async () => {
      const { repository, tunableSetting } = build();
      tunableSetting.findUnique.mockResolvedValue(row({ version: 5, value: '9' }));

      const saved = await repository.transaction((tx) =>
        tx.upsertWithVersion({ ...INPUT, value: '9', expectedVersion: 4 }),
      );

      expect(tunableSetting.updateMany).toHaveBeenCalledWith({
        where: { key: 'demo.limit', version: 4 },
        data: { value: '9', version: 5, updatedByUserId: 'admin-1' },
      });
      expect(saved).toMatchObject({ version: 5, value: '9' });
    });

    it('answers null when the stored version moved on', async () => {
      const { repository, tunableSetting } = build();
      tunableSetting.updateMany.mockResolvedValue({ count: 0 });
      await expect(
        repository.transaction((tx) => tx.upsertWithVersion({ ...INPUT, expectedVersion: 2 })),
      ).resolves.toBeNull();
    });

    it('answers null when the row vanished between the write and the re-read', async () => {
      const { repository, tunableSetting } = build();
      tunableSetting.findUnique.mockResolvedValue(null);
      await expect(
        repository.transaction((tx) => tx.upsertWithVersion({ ...INPUT, expectedVersion: 2 })),
      ).resolves.toBeNull();
    });

    it('finds and lists inside the transaction', async () => {
      const { repository, tunableSetting } = build();
      const result = await repository.transaction(async (tx) => ({
        one: await tx.find('demo.limit'),
        all: await tx.list(),
      }));
      expect(result.one?.key).toBe('demo.limit');
      expect(result.all).toHaveLength(1);
      tunableSetting.findUnique.mockResolvedValue(null);
      await expect(repository.transaction((tx) => tx.find('demo.none'))).resolves.toBeNull();
    });

    it('deletes only the version the caller read and says whether it did', async () => {
      const { repository, tunableSetting } = build();
      await expect(repository.transaction((tx) => tx.delete('demo.limit', 3))).resolves.toBe(true);
      expect(tunableSetting.deleteMany).toHaveBeenCalledWith({
        where: { key: 'demo.limit', version: 3 },
      });
      tunableSetting.deleteMany.mockResolvedValue({ count: 0 });
      await expect(repository.transaction((tx) => tx.delete('demo.limit', 3))).resolves.toBe(false);
    });

    it('appends a history row with the actor as the opaque user id', async () => {
      const { repository, tunableSettingHistory } = build();
      await repository.transaction((tx) =>
        tx.appendHistory({
          key: 'demo.limit',
          action: SettingChangeAction.Update,
          version: 2,
          oldValue: '8',
          newValue: '9',
          reason: 'raise',
          actor: 'admin-1',
        }),
      );
      expect(tunableSettingHistory.create).toHaveBeenCalledWith({
        data: {
          key: 'demo.limit',
          action: 'update',
          oldValue: '8',
          newValue: '9',
          version: 2,
          reason: 'raise',
          actorUserId: 'admin-1',
        },
      });
    });
  });

  describe('insertDefaults', () => {
    const LIMIT = { key: 'demo.limit', value: '10', defaultHash: 'h1' };
    const CEILING = { key: 'demo.ceiling', value: '50', defaultHash: 'h2' };

    it('never touches a key that has a row, so an admin value survives a deploy', async () => {
      const { repository, tunableSetting } = build();

      await expect(repository.insertDefaults([LIMIT, CEILING])).resolves.toBe(1);

      expect(tunableSetting.createMany).toHaveBeenCalledTimes(1);
      expect(tunableSetting.createMany).toHaveBeenCalledWith({
        data: [
          {
            key: 'demo.ceiling',
            value: '50',
            version: 1,
            defaultHash: 'h2',
            updatedByUserId: null,
          },
        ],
        skipDuplicates: true,
      });
      expect(tunableSetting.updateMany).not.toHaveBeenCalled();
    });

    it('counts only the rows the database inserted, and puts a reset key above its history', async () => {
      const { repository, tunableSetting, tunableSettingHistory } = build();
      tunableSetting.findMany.mockResolvedValue([]);
      tunableSetting.createMany
        .mockResolvedValueOnce({ count: 1 })
        .mockResolvedValueOnce({ count: 0 });
      tunableSettingHistory.aggregate.mockResolvedValueOnce({ _max: { version: 4 } });

      await expect(repository.insertDefaults([LIMIT, CEILING])).resolves.toBe(1);

      expect(tunableSetting.createMany.mock.calls[0]?.[0]).toMatchObject({
        data: [{ key: 'demo.limit', version: 5 }],
      });
    });

    it('does nothing for an empty list', async () => {
      const { repository, tunableSetting } = build();
      await expect(repository.insertDefaults([])).resolves.toBe(0);
      expect(tunableSetting.findMany).not.toHaveBeenCalled();
      expect(tunableSetting.createMany).not.toHaveBeenCalled();
    });
  });
});
