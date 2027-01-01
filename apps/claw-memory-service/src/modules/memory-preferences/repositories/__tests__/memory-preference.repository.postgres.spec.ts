import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { specDatabaseUrl } from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import { openSpecPrismaService } from '../../../../infrastructure/database/prisma/__tests__/support/spec-prisma-service.helper';
import type { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import { MemoryPreferenceRepository } from '../memory-preference.repository';

describe.skipIf(!specDatabaseUrl)('MemoryPreferenceRepository on PostgreSQL', () => {
  let prisma: PrismaService;
  let repository: MemoryPreferenceRepository;

  beforeAll(async () => {
    prisma = await openSpecPrismaService();
    repository = new MemoryPreferenceRepository(prisma);
  });

  afterAll(async () => prisma.onModuleDestroy());

  it('creates with defaults, then changes only the patched fields', async () => {
    const userId = randomUUID();
    expect(await repository.findByUserId(userId)).toBeNull();

    expect(await repository.upsert(userId, {})).toMatchObject({
      pausedAll: false,
      autoApproveThreshold: 0.85,
      defaultRetention: 'PERMANENT',
      defaultExpiresInDays: null,
      redactByDefault: true,
    });
    await repository.upsert(userId, {
      pausedAll: true,
      autoApproveThreshold: 0.5,
      defaultRetention: 'EXPIRING',
      defaultExpiresInDays: 30,
      redactByDefault: false,
    });
    expect(await repository.upsert(userId, { defaultExpiresInDays: null })).toMatchObject({
      pausedAll: true,
      autoApproveThreshold: 0.5,
      defaultExpiresInDays: null,
      redactByDefault: false,
    });
    expect(await repository.upsert(userId, {})).toMatchObject({ pausedAll: true });
    expect((await repository.findByUserId(userId))?.defaultRetention).toBe('EXPIRING');
  });
});
