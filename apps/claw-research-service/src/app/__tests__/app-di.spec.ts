import 'reflect-metadata';
import { Socket } from 'node:net';
import { Test } from '@nestjs/testing';
import { afterAll, describe, expect, it, vi } from 'vitest';

// Builds the REAL AppModule, only the database and Redis edges replaced. A provider Nest cannot resolve stops the
// service at boot and no other spec builds the whole graph (rules/22). compile() runs no lifecycle
// hook, so nothing connects and no background loop starts.
describe('Research AppModule dependency injection', () => {
  let close: (() => Promise<void>) | undefined;

  afterAll(async () => {
    await close?.();
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it('resolves every provider of the whole app graph without opening a connection', async () => {
    const connect = vi.spyOn(Socket.prototype, 'connect');
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('REDIS_URL', 'redis://localhost:1');
    vi.stubEnv('RABBITMQ_URL', 'amqp://localhost:1');
    vi.stubEnv('JWT_SECRET', 'x'.repeat(32));
    vi.stubEnv('INTER_SERVICE_AUTH_TOKEN', 'x'.repeat(32));
    vi.stubEnv('RESEARCH_DATABASE_URL', 'postgresql://localhost:1/claw_research');
    vi.stubEnv('RESEARCH_ROLE', 'api');
    vi.stubEnv('ENCRYPTION_KEY', 'd4'.repeat(32));
    const { AppModule } = await import('../app.module');
    const { PrismaService } = await import('../../infrastructure/database/prisma/prisma.service');
    const { REDIS_CLIENT } = await import('../../infrastructure/redis/constants/redis.constants');
    const redis = { quit: vi.fn(), disconnect: vi.fn() };

    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(PrismaService)
      .useValue({})
      .overrideProvider(REDIS_CLIENT)
      .useValue(redis)
      .compile();
    close = () => moduleRef.close();

    expect(moduleRef.get(AppModule)).toBeInstanceOf(AppModule);
    expect(connect).not.toHaveBeenCalled();
  }, 120_000);

  it('resolves every provider of the job worker graph without opening a connection', async () => {
    const connect = vi.spyOn(Socket.prototype, 'connect');
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('REDIS_URL', 'redis://localhost:1');
    vi.stubEnv('RABBITMQ_URL', 'amqp://localhost:1');
    vi.stubEnv('JWT_SECRET', 'x'.repeat(32));
    vi.stubEnv('INTER_SERVICE_AUTH_TOKEN', 'x'.repeat(32));
    vi.stubEnv('RESEARCH_DATABASE_URL', 'postgresql://localhost:1/claw_research');
    vi.resetModules();
    vi.stubEnv('RESEARCH_ROLE', 'worker');
    vi.stubEnv('ENCRYPTION_KEY', 'd4'.repeat(32));
    const { AppModule } = await import('../app.module');
    const { PrismaService } = await import('../../infrastructure/database/prisma/prisma.service');
    const { REDIS_CLIENT } = await import('../../infrastructure/redis/constants/redis.constants');
    const redis = { quit: vi.fn(), disconnect: vi.fn() };

    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(PrismaService)
      .useValue({})
      .overrideProvider(REDIS_CLIENT)
      .useValue(redis)
      .compile();
    await close?.();
    close = () => moduleRef.close();

    expect(moduleRef.get(AppModule)).toBeInstanceOf(AppModule);
    expect(connect).not.toHaveBeenCalled();
  }, 120_000);
});
