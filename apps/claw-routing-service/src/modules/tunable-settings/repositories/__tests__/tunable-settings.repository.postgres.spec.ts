import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { SettingChangeAction } from '@claw/shared-settings';

import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import { TunableSettingsRepository } from '../tunable-settings.repository';

describe.skipIf(!specDatabaseUrl)('TunableSettingsRepository on PostgreSQL', () => {
  let repository: TunableSettingsRepository;
  let close: () => Promise<void>;

  beforeAll(() => {
    const database = connectSpecDatabase();
    repository = new TunableSettingsRepository(database.prisma);
    close = database.close;
  });

  afterAll(async () => close());

  it('seeds a default once and never overwrites a stored value', async () => {
    const key = `test.${randomUUID()}`;

    expect(await repository.insertDefaults([{ key, value: '1', defaultHash: 'h1' }])).toBe(1);
    expect(await repository.insertDefaults([{ key, value: '2', defaultHash: 'h2' }])).toBe(0);

    expect(await repository.find(key)).toMatchObject({ value: '1', version: 1, defaultHash: 'h1' });
    expect((await repository.list()).map((row) => row.key)).toContain(key);
  });

  it('writes only against the version read, and re-creates a reset key above its history', async () => {
    const key = `test.${randomUUID()}`;
    const write = (expectedVersion: number, value: string): ReturnType<typeof repository.find> =>
      repository.transaction(async (tx) =>
        tx.upsertWithVersion({ key, value, expectedVersion, defaultHash: 'h', actor: 'admin' }),
      );

    expect(await write(0, '5')).toMatchObject({ version: 1 });
    expect(await write(0, '6')).toBeNull();
    expect(await write(1, '7')).toMatchObject({ value: '7', version: 2 });
    expect(await write(1, '8')).toBeNull();
    await repository.transaction(async (tx) => {
      await tx.appendHistory({
        key,
        action: SettingChangeAction.Update,
        oldValue: '5',
        newValue: '7',
        version: 2,
        reason: 'tune',
        actor: 'admin',
      });
      expect(await tx.delete(key, 1)).toBe(false);
      expect(await tx.delete(key, 2)).toBe(true);
      expect((await tx.list()).map((row) => row.key)).not.toContain(key);
      expect(await tx.find(key)).toBeNull();
    });

    expect(await repository.history(key, 10)).toMatchObject([
      { oldValue: '5', newValue: '7', reason: 'tune', actor: 'admin' },
    ]);
    expect(await write(0, '9')).toMatchObject({ version: 3 });
    expect(await repository.insertDefaults([])).toBe(0);
  });
});
