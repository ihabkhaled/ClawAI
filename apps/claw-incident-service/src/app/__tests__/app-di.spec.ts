import 'reflect-metadata';
import { Test } from '@nestjs/testing';
import { describe, expect, it, vi } from 'vitest';

describe('Incident AppModule dependency injection', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('resolves the whole app graph, the fix request modules included, without a runner secret', async () => {
    vi.stubEnv('INCIDENT_DATABASE_URL', 'postgresql://localhost:5432/claw_incident');
    vi.stubEnv('REDIS_URL', 'redis://localhost:1');
    vi.stubEnv('RABBITMQ_URL', 'amqp://localhost:1');
    vi.stubEnv('AUTH_SERVICE_URL', 'https://auth-service:4001');
    vi.stubEnv('INTER_SERVICE_AUTH_TOKEN', 'x'.repeat(32));
    vi.stubEnv('JWT_SECRET', 'x'.repeat(32));
    vi.stubEnv('INCIDENT_HEAL_TOKEN', undefined);
    const { AppModule } = await import('../app.module');
    const { PrismaService } = await import('../../infrastructure/database/prisma/prisma.service');
    const { HealRunnerController } =
      await import('../../modules/incident-fixes/controllers/heal-runner.controller');
    const { IncidentAdminController } =
      await import('../../modules/incident-admin/controllers/incident-admin.controller');

    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(PrismaService)
      .useValue({})
      .compile();

    expect(moduleRef.get(HealRunnerController, { strict: false })).toBeDefined();
    expect(moduleRef.get(IncidentAdminController, { strict: false })).toBeDefined();
  });
});
