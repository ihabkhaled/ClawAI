import { SettingChangeAction } from '@claw/shared-settings';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { uid } from '../../../../infrastructure/database/prisma/__tests__/support/money-rows.helper';
import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import { TUNABLE_SETTINGS_DELETED_ACTOR } from '../../constants/tunable-settings.constants';
import { TunableSettingsRepository } from '../tunable-settings.repository';

describe.skipIf(!specDatabaseUrl)('TunableSettingsRepository on PostgreSQL', () => {
  let close: () => Promise<void>;
  let repository: TunableSettingsRepository;

  beforeAll(() => {
    const database = connectSpecDatabase();
    close = database.close;
    repository = new TunableSettingsRepository(database.prisma);
  });

  afterAll(async () => close());

  const upsert = (
    key: string,
    value: string,
    expectedVersion: number,
  ): ReturnType<TunableSettingsRepository['find']> =>
    repository.transaction((tx) =>
      tx.upsertWithVersion({ key, value, expectedVersion, defaultHash: 'h', actor: 'admin' }),
    );

  const history = (key: string, version: number, actor: string | null): Promise<void> =>
    repository.transaction((tx) =>
      tx.appendHistory({
        key,
        action: SettingChangeAction.Update,
        oldValue: '1',
        newValue: '2',
        version,
        reason: 'r',
        actor: actor as string,
      }),
    );

  it('inserts missing defaults only and never overwrites a stored value', async () => {
    const key = uid('key');

    expect(await repository.insertDefaults([{ key, value: '1', defaultHash: 'h' }])).toBe(1);
    expect(await repository.insertDefaults([{ key, value: '9', defaultHash: 'h2' }])).toBe(0);

    expect(await repository.find(key)).toMatchObject({ value: '1', version: 1, updatedBy: null });
    expect((await repository.list()).map((row) => row.key)).toContain(key);
    expect(await repository.find(uid('key'))).toBeNull();
  });

  it('writes only from the version the caller read, and comes back above any past version', async () => {
    const key = uid('key');

    expect(await upsert(key, '1', 0)).toMatchObject({ version: 1, updatedBy: 'admin' });
    expect(await upsert(key, '2', 0)).toBeNull();
    expect(await upsert(key, '2', 1)).toMatchObject({ value: '2', version: 2 });
    expect(await upsert(key, '3', 1)).toBeNull();
    await history(key, 7, 'admin');

    expect(await repository.transaction((tx) => tx.delete(key, 1))).toBe(false);
    expect(await repository.transaction((tx) => tx.delete(key, 2))).toBe(true);
    expect(await upsert(key, '4', 0)).toMatchObject({ version: 8 });
    const seen = await repository.transaction(async (tx) => ({
      one: await tx.find(key),
      keys: (await tx.list()).map((row) => row.key),
      none: await tx.find(uid('key')),
    }));
    expect(seen.one?.value).toBe('4');
    expect(seen.keys).toContain(key);
    expect(seen.none).toBeNull();
  });

  it('reads history newest first and names an erased actor', async () => {
    const key = uid('key');
    await history(key, 1, 'admin');
    await new Promise((resolve) => setTimeout(resolve, 5));
    await history(key, 2, null);

    const entries = await repository.history(key, 10);

    expect(entries.map((entry) => entry.version)).toEqual([2, 1]);
    expect(entries[0]?.actor).toBe(TUNABLE_SETTINGS_DELETED_ACTOR);
    expect(Date.parse(entries[1]?.createdAt ?? '')).toBeGreaterThan(Date.now() - 60_000);
    expect(await repository.history(key, 1)).toHaveLength(1);
  });

  it('rolls a failed change back', async () => {
    const key = uid('key');

    await expect(
      repository.transaction(async (tx) => {
        await tx.upsertWithVersion({
          key,
          value: '1',
          expectedVersion: 0,
          defaultHash: 'h',
          actor: 'admin',
        });
        throw new Error('no');
      }),
    ).rejects.toThrow('no');

    expect(await repository.find(key)).toBeNull();
  });
});
