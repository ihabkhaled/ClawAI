import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { specDatabaseUrl } from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import { openSpecPrismaService } from '../../../../infrastructure/database/prisma/__tests__/support/spec-prisma-service.helper';
import type { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import { MemoryAuditLogRepository } from '../memory-audit-log.repository';

describe.skipIf(!specDatabaseUrl)('MemoryAuditLogRepository on PostgreSQL', () => {
  let prisma: PrismaService;
  let repository: MemoryAuditLogRepository;

  beforeAll(async () => {
    prisma = await openSpecPrismaService();
    repository = new MemoryAuditLogRepository(prisma);
  });

  afterAll(async () => prisma.onModuleDestroy());

  it('writes entries with and without details and reads them newest first', async () => {
    const userId = randomUUID();
    const memoryId = randomUUID();
    const first = await repository.write({
      userId,
      memoryId,
      action: 'CREATED',
      actor: userId,
      details: { field: 'content', n: [1, 2] },
    });
    const second = await repository.write({ userId, memoryId, action: 'UPDATED', actor: 'system' });
    const third = await repository.write({
      userId,
      action: 'DELETED',
      actor: userId,
      details: null,
    });

    expect(first.details).toEqual({ field: 'content', n: [1, 2] });
    expect(second.details).toBeNull();
    expect(third).toMatchObject({ memoryId: null, details: null });
    expect((await repository.findByMemoryId(memoryId)).map((log) => log.id)).toEqual([
      second.id,
      first.id,
    ]);
    expect((await repository.findByUserId(userId, 1)).map((log) => log.id)).toEqual([third.id]);
  });
});
