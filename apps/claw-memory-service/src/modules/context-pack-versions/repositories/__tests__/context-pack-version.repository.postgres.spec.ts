import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { specDatabaseUrl } from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import { openSpecPrismaService } from '../../../../infrastructure/database/prisma/__tests__/support/spec-prisma-service.helper';
import type { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import type { VersionPayload } from '../../types/context-pack-version.types';
import { ContextPackVersionRepository } from '../context-pack-version.repository';

const payload = (name: string): VersionPayload =>
  ({ name, description: null, tags: [], items: [] }) as VersionPayload;

describe.skipIf(!specDatabaseUrl)('ContextPackVersionRepository on PostgreSQL', () => {
  let prisma: PrismaService;
  let repository: ContextPackVersionRepository;

  beforeAll(async () => {
    prisma = await openSpecPrismaService();
    repository = new ContextPackVersionRepository(prisma);
  });

  afterAll(async () => prisma.onModuleDestroy());

  const pack = async (): Promise<string> =>
    (
      await prisma.orm.public.ContextPack.create({
        userId: randomUUID(),
        ownerUserId: randomUUID(),
        name: 'p',
      })
    ).id;

  it('snapshots versions, lists them without the payload and refuses a duplicate', async () => {
    const packId = await pack();
    await repository.snapshot(packId, 1, payload('one'), 'u', null);
    await repository.snapshot(packId, 2, payload('two'), 'u', 'second');

    const list = await repository.listForPack(packId);
    expect(list.map((row) => row.version)).toEqual([2, 1]);
    expect(list[0]).not.toHaveProperty('payloadJson');
    expect(await repository.listForPack(packId, 1)).toHaveLength(1);
    expect((await repository.findByVersion(packId, 2))?.payloadJson).toEqual(payload('two'));
    expect(await repository.findByVersion(packId, 3)).toBeNull();
    await expect(repository.snapshot(packId, 2, payload('x'), 'u', null)).rejects.toThrow();
  });

  it('prunes all but the newest versions of that pack', async () => {
    const packId = await pack();
    const other = await pack();
    for (const version of [1, 2, 3]) {
      await repository.snapshot(packId, version, payload('p'), 'u', null);
    }
    await repository.snapshot(other, 1, payload('o'), 'u', null);

    expect(await repository.prune(packId, 2)).toBe(1);
    expect(await repository.prune(packId, 2)).toBe(0);
    expect((await repository.listForPack(packId)).map((row) => row.version)).toEqual([3, 2]);
    expect(await repository.listForPack(other)).toHaveLength(1);
  });
});
