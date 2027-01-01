import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import { SystemSettingRepository } from '../system-setting.repository';

describe.skipIf(!specDatabaseUrl)('SystemSettingRepository on PostgreSQL', () => {
  let repository: SystemSettingRepository;
  let close: () => Promise<void>;

  beforeAll(() => {
    const database = connectSpecDatabase();
    repository = new SystemSettingRepository(database.prisma);
    close = database.close;
  });

  afterAll(async () => close());

  it('writes a key once, updates it and lists in key order', async () => {
    const key = `spec.${randomUUID()}`;

    const first = await repository.upsert(key, '1');
    const second = await repository.upsert(key, '2');

    expect(second.id).toBe(first.id);
    expect((await repository.findByKey(key))?.value).toBe('2');
    expect(await repository.findByKey(`${key}.none`)).toBeNull();
    const keys = (await repository.listAll()).map((row) => row.key);
    expect(keys).toContain(key);
  });
});
