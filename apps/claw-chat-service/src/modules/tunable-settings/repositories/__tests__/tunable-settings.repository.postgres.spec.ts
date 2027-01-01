import { randomUUID } from 'node:crypto';
import { SettingChangeAction, type SettingUpsertInput } from '@claw/shared-settings';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { specDatabaseUrl } from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import { openSpecPrismaService } from '../../../../infrastructure/database/prisma/__tests__/support/spec-prisma-service.helper';
import type { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import { TunableSettingsRepository } from '../tunable-settings.repository';

describe.skipIf(!specDatabaseUrl)('TunableSettingsRepository on PostgreSQL', () => {
  let prisma: PrismaService;
  let repository: TunableSettingsRepository;

  beforeAll(async () => {
    prisma = await openSpecPrismaService();
    repository = new TunableSettingsRepository(prisma);
  });

  afterAll(async () => prisma.onModuleDestroy());

  const write = (key: string, value: string, expectedVersion: number): SettingUpsertInput => ({
    key,
    value,
    expectedVersion,
    actor: 'admin',
    defaultHash: 'h',
  });

  it('seeds a default once and never overwrites a stored value', async () => {
    const key = `spec.${randomUUID()}`;
    expect(await repository.insertDefaults([{ key, value: '1', defaultHash: 'h' }])).toBe(1);
    expect(await repository.insertDefaults([{ key, value: '2', defaultHash: 'h' }])).toBe(0);
    expect(await repository.find(key)).toMatchObject({ value: '1', version: 1, updatedBy: null });
    expect(await repository.find('missing')).toBeNull();
    expect((await repository.list()).map((row) => row.key)).toContain(key);
  });

  it('writes by compare-and-set, keeps history and never reuses a version', async () => {
    const key = `spec.${randomUUID()}`;
    await repository.transaction(async (tx) => {
      expect(await tx.find(key)).toBeNull();
      expect(await tx.upsertWithVersion(write(key, '5', 0))).toMatchObject({ version: 1 });
      expect(await tx.upsertWithVersion(write(key, '6', 0))).toBeNull();
      expect(await tx.upsertWithVersion(write(key, '6', 9))).toBeNull();
      expect(await tx.upsertWithVersion(write(key, '6', 1))).toMatchObject({
        value: '6',
        version: 2,
        updatedBy: 'admin',
      });
      await tx.appendHistory({
        key,
        action: SettingChangeAction.Update,
        version: 2,
        oldValue: '5',
        newValue: '6',
        reason: 'r',
        actor: 'admin',
      });
      expect((await tx.list()).map((row) => row.key)).toContain(key);
      expect(await tx.delete(key, 1)).toBe(false);
      expect(await tx.delete(key, 2)).toBe(true);
      expect(await tx.upsertWithVersion(write(key, '7', 0))).toMatchObject({ version: 3 });
    });

    expect(await repository.history(key, 5)).toMatchObject([
      { key, version: 2, oldValue: '5', newValue: '6', actor: 'admin' },
    ]);
  });
});
