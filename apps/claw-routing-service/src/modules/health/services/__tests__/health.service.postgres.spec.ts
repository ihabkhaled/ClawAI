import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { HealthCheckStatus, ServiceStatus } from '../../../../common/enums';
import type { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import type { RedisService } from '../../../../infrastructure/redis/redis.service';
import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import { HealthService } from '../health.service';

describe.skipIf(!specDatabaseUrl)('HealthService on PostgreSQL', () => {
  let prisma: PrismaService;
  let close: () => Promise<void>;

  beforeAll(() => {
    const database = connectSpecDatabase();
    prisma = database.prisma;
    close = database.close;
  });

  afterAll(async () => close());

  const redis = (reply: string): RedisService =>
    ({ getClient: () => ({ ping: async () => reply }) }) as unknown as RedisService;

  it('reports the database up when it answers, and down when it cannot', async () => {
    const up = await new HealthService(prisma, redis('PONG')).check();
    const closed = connectSpecDatabase();
    await closed.close();
    const down = await new HealthService(closed.prisma, redis('nope')).check();

    expect(up).toMatchObject({
      status: HealthCheckStatus.OK,
      services: { database: ServiceStatus.UP },
    });
    expect(down).toMatchObject({
      status: HealthCheckStatus.DOWN,
      services: { database: ServiceStatus.DOWN, redis: ServiceStatus.DOWN },
    });
  });
});
