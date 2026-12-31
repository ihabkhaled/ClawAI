import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import { seedUser } from '../../../../infrastructure/database/prisma/__tests__/support/spec-factories.helper';
import { TunableSettingsRepository } from '../tunable-settings.repository';

describe.skipIf(!specDatabaseUrl)('TunableSettingsRepository on PostgreSQL', () => {
  let repository: TunableSettingsRepository;
  let close: () => Promise<void>;
  let actor: string;

  beforeAll(async () => {
    const database = connectSpecDatabase();
    repository = new TunableSettingsRepository(database.prisma);
    close = database.close;
    actor = (await seedUser(database.prisma)).id;
  });

  afterAll(async () => close());

  const write = (key: string, value: string, expectedVersion: number) =>
    repository.transaction(async (tx) => {
      const row = await tx.upsertWithVersion({
        key,
        value,
        expectedVersion,
        defaultHash: 'h',
        actor,
      });
      if (row !== null) {
        await tx.appendHistory({
          key,
          action: 'UPDATE' as never,
          oldValue: null,
          newValue: value,
          version: row.version,
          reason: 'spec',
          actor,
        });
      }
      return row;
    });

  it('seeds a default once and writes only on the version the caller read', async () => {
    const key = `spec.${randomUUID()}`;

    expect(await repository.insertDefaults([{ key, value: '1', defaultHash: 'h' }])).toBe(1);
    expect(await repository.insertDefaults([{ key, value: '9', defaultHash: 'h' }])).toBe(0);
    expect(await repository.find(key)).toMatchObject({ value: '1', version: 1 });
    expect(await write(key, '2', 0)).toBeNull();
    expect(await write(key, '2', 7)).toBeNull();
    expect(await write(key, '2', 1)).toMatchObject({ value: '2', version: 2 });
    expect((await repository.list()).map((row) => row.key)).toContain(key);
    expect((await repository.history(key, 10)).map((entry) => entry.version)).toEqual([2]);
  });

  it('brings a reset key back above every version it ever had', async () => {
    const key = `spec.${randomUUID()}`;
    await write(key, 'a', 0);

    const removed = await repository.transaction(async (tx) => {
      expect((await tx.find(key))?.version).toBe(1);
      expect((await tx.list()).map((row) => row.key)).toContain(key);
      return [await tx.delete(key, 5), await tx.delete(key, 1)];
    });

    expect(removed).toEqual([false, true]);
    expect(await repository.find(key)).toBeNull();
    expect(await write(key, 'b', 0)).toMatchObject({ value: 'b', version: 2 });
  });
});
