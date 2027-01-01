// The real HealthModule in a real Nest app: it is wired, it answers without a worker, and never says DOWN for it.

import { RabbitMQService } from '@claw/shared-rabbitmq';
import { InMemorySettingsDatabase } from '@claw/shared-settings-nest/testing';
import { Global, type INestApplication, Module } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { ClamavClient } from '../../../infrastructure/clamav/clamav.client';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { RedisService } from '../../../infrastructure/redis/redis.service';
import { HealthModule } from '../health.module';
import { prismaDouble } from '../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';

vi.mock('../../../app/config/app.config', () => ({
  // Nothing listens on port 1.
  AppConfig: { get: () => ({ CONVERT_WORKER_URL: 'http://127.0.0.1:1' }) },
}));

@Global()
@Module({
  providers: [
    {
      provide: PrismaService,
      useValue: Object.assign(new InMemorySettingsDatabase(), {
        query: async () => [],
        raw: prismaDouble({}).raw,
      }),
    },
    { provide: RedisService, useValue: { getClient: () => ({ ping: async () => 'PONG' }) } },
    { provide: ClamavClient, useValue: { ping: async () => true } },
    { provide: RabbitMQService, useValue: { publish: vi.fn() } },
  ],
  exports: [PrismaService, RedisService, ClamavClient, RabbitMQService],
})
class ServiceInfrastructureModule {}

describe('HealthModule', () => {
  let app: INestApplication;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [ServiceInfrastructureModule, HealthModule],
    }).compile();
    app = moduleRef.createNestApplication();
    await app.listen(0, '127.0.0.1');
  });

  afterAll(async () => {
    await app.close();
  });

  it('starts without the convert worker and answers 200, degraded, with the worker down', async () => {
    const response = await fetch(`${await app.getUrl()}/health`);

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      status: 'degraded',
      services: { database: 'up', redis: 'up', clamav: 'up', convertWorker: 'down' },
    });
  });
});
