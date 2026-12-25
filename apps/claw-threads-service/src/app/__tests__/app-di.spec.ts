import 'reflect-metadata';
import { Socket } from 'node:net';
import { Test } from '@nestjs/testing';
import { afterAll, describe, expect, it, vi } from 'vitest';

// Builds the REAL AppModule, only the database edges replaced. A provider Nest cannot resolve stops the
// service at boot and no other spec builds the whole graph (rules/22). compile() runs no lifecycle
// hook, so nothing connects and no background loop starts.
describe('Threads AppModule dependency injection', () => {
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
    vi.stubEnv('THREADS_DATABASE_URL', 'postgresql://localhost:1/claw_threads');
    vi.stubEnv('AUTH_SERVICE_URL', 'https://localhost:1');
    vi.stubEnv('THREAD_GENERATION_SERVICE_URL', 'https://localhost:1');
    const { AppModule } = await import('../app.module');
    const { PrismaService } = await import('../../infrastructure/database/prisma/prisma.service');

    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(PrismaService)
      .useValue({})
      .compile();
    close = () => moduleRef.close();

    expect(moduleRef.get(AppModule)).toBeInstanceOf(AppModule);
    expect(connect).not.toHaveBeenCalled();
  }, 120_000);
});
