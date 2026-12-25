import 'reflect-metadata';
import { Socket } from 'node:net';
import { Test } from '@nestjs/testing';
import { afterAll, describe, expect, it, vi } from 'vitest';

// Builds the REAL AppModule, only the database and Redis edges replaced. A provider Nest cannot resolve stops the
// service at boot and no other spec builds the whole graph (rules/22). compile() runs no lifecycle
// hook, so nothing connects and no background loop starts.
describe('Audit AppModule dependency injection', () => {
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
    vi.stubEnv('AUDIT_MONGODB_URI', 'mongodb://localhost:1/claw_audit');
    vi.stubEnv('FILE_SERVICE_URL', 'https://localhost:1');
    vi.stubEnv('AUTH_SERVICE_URL', 'https://localhost:1');
    const { AppModule } = await import('../app.module');
    const { REDIS_CLIENT } = await import('../../infrastructure/redis/constants/redis.constants');
    const redis = { quit: vi.fn(), disconnect: vi.fn() };
    const { getConnectionToken } = await import('@nestjs/mongoose');
    const connection = { models: {}, model: () => ({}), close: vi.fn() };

    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(REDIS_CLIENT)
      .useValue(redis)
      .overrideProvider(getConnectionToken())
      .useValue(connection)
      .compile();
    close = () => moduleRef.close();

    expect(moduleRef.get(AppModule)).toBeInstanceOf(AppModule);
    expect(connect).not.toHaveBeenCalled();
  }, 120_000);
});
