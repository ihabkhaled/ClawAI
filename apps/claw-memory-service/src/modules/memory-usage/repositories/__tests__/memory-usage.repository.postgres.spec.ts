import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { specDatabaseUrl } from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import { openSpecPrismaService } from '../../../../infrastructure/database/prisma/__tests__/support/spec-prisma-service.helper';
import type { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import { MemoryUsageRepository } from '../memory-usage.repository';

describe.skipIf(!specDatabaseUrl)('MemoryUsageRepository on PostgreSQL', () => {
  let prisma: PrismaService;
  let repository: MemoryUsageRepository;

  beforeAll(async () => {
    prisma = await openSpecPrismaService();
    repository = new MemoryUsageRepository(prisma);
  });

  afterAll(async () => prisma.onModuleDestroy());

  it('writes a batch and reads it by memory and by message', async () => {
    const memoryId = randomUUID();
    const messageId = randomUUID();
    const row = { memoryId, userId: 'u', threadId: 't', messageId, score: 0.75 };

    expect(await repository.writeMany([])).toBe(0);
    expect(await repository.writeMany([row, { ...row, messageId: 'o', reason: 'why' }])).toBe(2);
    expect(await repository.findByMessageId(messageId)).toMatchObject([
      { memoryId, score: 0.75, reason: null },
    ]);
    expect((await repository.findByMemoryId(memoryId)).map((use) => use.reason).sort()).toEqual(
      [null, 'why'].sort(),
    );
    expect(await repository.findByMemoryId(memoryId, 1)).toHaveLength(1);
  });
});
