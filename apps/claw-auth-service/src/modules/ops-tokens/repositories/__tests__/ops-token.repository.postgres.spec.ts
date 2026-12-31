import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import { OpsTokenRepository } from '../ops-token.repository';

describe.skipIf(!specDatabaseUrl)('OpsTokenRepository on PostgreSQL', () => {
  let repository: OpsTokenRepository;
  let close: () => Promise<void>;

  beforeAll(() => {
    const database = connectSpecDatabase();
    repository = new OpsTokenRepository(database.prisma);
    close = database.close;
  });

  afterAll(async () => close());

  const create = (createdByUserId: string, expiresAt = new Date(Date.now() + 3_600_000)) =>
    repository.create({
      name: 'n',
      tokenHash: randomUUID(),
      tokenPrefix: 'spec',
      createdByUserId,
      expiresAt,
    } as never);

  it('counts live tokens, records use and revokes once', async () => {
    const userId = randomUUID();
    const token = await create(userId);
    await create(userId, new Date(Date.now() - 1000));

    expect(await repository.countActiveForUser(userId, new Date())).toBe(1);
    await repository.recordUse(token.id, new Date());
    await repository.recordUse(token.id, new Date());
    expect(await repository.findByHash(token.tokenHash)).toMatchObject({ useCount: 2 });
    expect((await repository.listAll()).map((row) => row.id)).toContain(token.id);
    expect((await repository.revoke(token.id, new Date()))?.revokedAt).toBeInstanceOf(Date);
    expect(await repository.revoke(token.id, new Date())).toBeNull();
    expect(await repository.countActiveForUser(userId, new Date())).toBe(0);
    await expect(repository.recordUse('missing', new Date())).rejects.toThrow('OpsAccessToken');
  });
});
