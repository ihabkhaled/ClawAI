import { randomUUID } from 'node:crypto';
import type { RabbitMQService } from '@claw/shared-rabbitmq';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { specDatabaseUrl } from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import { openSpecPrismaService } from '../../../../infrastructure/database/prisma/__tests__/support/spec-prisma-service.helper';
import type { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import { ContextPacksRepository } from '../../../context-packs/repositories/context-packs.repository';
import { ContextPackVersionRepository } from '../../repositories/context-pack-version.repository';
import { ContextPackVersionService } from '../context-pack-version.service';

describe.skipIf(!specDatabaseUrl)('ContextPackVersionService revert on PostgreSQL', () => {
  let prisma: PrismaService;
  let packs: ContextPacksRepository;
  let service: ContextPackVersionService;

  beforeAll(async () => {
    prisma = await openSpecPrismaService();
    packs = new ContextPacksRepository(prisma);
    service = new ContextPackVersionService(
      new ContextPackVersionRepository(prisma),
      packs,
      prisma,
      { publish: vi.fn() } as unknown as RabbitMQService,
    );
  });

  afterAll(async () => prisma.onModuleDestroy());

  it('restores the items and metadata of a version and records the new one', async () => {
    const userId = randomUUID();
    const { id } = await packs.create({ userId, name: 'before', tags: ['a'] });
    const item = await packs.addItem({ contextPackId: id, content: 'original', pinned: true });
    await service.snapshotCurrent(id, userId);
    await packs.update(id, { name: 'after', tags: ['b'] });
    await packs.updateItem(item.id, { content: 'changed' });
    await packs.addItem({ contextPackId: id, content: 'extra' });

    const reverted = await service.revertToVersion(id, 1, userId);

    const pack = await packs.findById(id);
    expect(pack).toMatchObject({ name: 'before', tags: ['a'], version: 3 });
    expect(pack?.items.map((row) => [row.content, row.pinned])).toEqual([['original', true]]);
    expect(reverted.version).toBe(3);
    expect((await service.listVersions(id, userId)).map((row) => row.version)).toEqual([3, 2, 1]);
  });
});
