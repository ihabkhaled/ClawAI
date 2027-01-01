import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { specDatabaseUrl } from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import { openSpecPrismaService } from '../../../../infrastructure/database/prisma/__tests__/support/spec-prisma-service.helper';
import type { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import type { RedisService } from '../../../../infrastructure/redis/redis.service';
import { HealthService } from '../health.service';

describe.skipIf(!specDatabaseUrl)('HealthService on PostgreSQL', () => {
  let prisma: PrismaService;
  const redis = {
    getClient: () => ({ ping: vi.fn().mockResolvedValue('PONG') }),
  } as unknown as RedisService;

  beforeAll(async () => {
    prisma = await openSpecPrismaService();
  });

  afterAll(async () => prisma.onModuleDestroy());

  it('reports the database up when the probe runs, degraded when it cannot', async () => {
    expect(await new HealthService(prisma, redis).check()).toMatchObject({
      status: 'ok',
      services: { database: 'up', redis: 'up' },
    });
    const broken = { raw: prisma.raw, query: vi.fn().mockRejectedValue(new Error('gone')) };
    expect(
      await new HealthService(broken as unknown as PrismaService, redis).check(),
    ).toMatchObject({ status: 'degraded', services: { database: 'down' } });
  });
});
