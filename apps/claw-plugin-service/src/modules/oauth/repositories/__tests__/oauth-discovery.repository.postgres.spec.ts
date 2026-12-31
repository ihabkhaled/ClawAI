import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { uid } from '../../../../infrastructure/database/prisma/__tests__/support/plugin-rows.helper';
import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import { OAuthDiscoveryRepository } from '../oauth-discovery.repository';

const NOW = new Date('2026-05-01T00:00:00.000Z');
const EXPIRES = new Date('2026-06-01T00:00:00.000Z');

describe.skipIf(!specDatabaseUrl)('OAuthDiscoveryRepository on PostgreSQL', () => {
  let close: () => Promise<void>;
  let repository: OAuthDiscoveryRepository;

  beforeAll(() => {
    const database = connectSpecDatabase();
    close = database.close;
    repository = new OAuthDiscoveryRepository(database.prisma);
  });

  afterAll(async () => close());

  it('keeps the first registration and replaces only the blob that was read', async () => {
    const key = uid('server');
    const value = (sealed: string): { sealed: string; keyVersion: number; expiresAt: Date } => ({
      sealed,
      keyVersion: 1,
      expiresAt: EXPIRES,
    });

    await repository.insertIfAbsent(key, value('first'), NOW);
    await repository.insertIfAbsent(key, value('second'), NOW);
    expect(await repository.find(key)).toEqual({ sealed: 'first', expiresAt: EXPIRES });

    expect(await repository.replaceIfUnchanged(key, 'other', value('x'), NOW)).toBe(false);
    expect(await repository.replaceIfUnchanged(key, 'first', value('third'), NOW)).toBe(true);
    expect((await repository.find(key))?.sealed).toBe('third');

    await repository.delete(key);
    expect(await repository.find(key)).toBeNull();
  });
});
