import { NestFactory } from '@nestjs/core';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

/**
 * A restart must hand back the answers being written BEFORE Redis, the database and the broker close,
 * or the turn throws on a closed connection with nowhere to report it. Nest destroys modules by
 * distance from the root and global modules last; this pins that for the real module graph.
 */
type ModuleRef = { name: string; distance: number };
type Scanned = { container: { getModules: () => Map<string, ModuleRef> } };

describe('the order modules are destroyed in', () => {
  let order: string[] = [];

  beforeAll(async () => {
    vi.stubEnv('CHAT_DATABASE_URL', 'postgresql://user:pass@localhost:1/chat');
    vi.stubEnv('REDIS_URL', 'redis://localhost:1');
    vi.stubEnv('RABBITMQ_URL', 'amqp://localhost:1');
    vi.stubEnv('JWT_SECRET', 'a'.repeat(40));
    vi.stubEnv('INTER_SERVICE_AUTH_TOKEN', 'b'.repeat(40));
    const { AppModule } = await import('../app/app.module');
    // Preview scans the module graph and distances without connecting to anything.
    const app = (await NestFactory.createApplicationContext(AppModule, {
      preview: true,
      logger: false,
    })) as unknown as Scanned;
    // The order of NestApplicationContext.callDestroyHook: farthest first, then reversed.
    order = [...app.container.getModules().values()]
      .sort((a, b) => b.distance - a.distance)
      .reverse()
      .map((module) => module.name);
  }, 60_000);

  afterAll(() => {
    vi.unstubAllEnvs();
  });

  it('destroys the chat module, where the shutdown hands turns back, before every connection', () => {
    const chat = order.indexOf('ChatMessagesModule');
    expect(chat).toBeGreaterThanOrEqual(0);
    for (const connection of ['RedisModule', 'PrismaModule', 'RabbitMQModule']) {
      expect(order.indexOf(connection)).toBeGreaterThan(chat);
    }
  });

  it('closes the broker after Redis and the database, which is why handing back comes first', () => {
    expect(order.indexOf('RabbitMQModule')).toBeGreaterThan(order.indexOf('PrismaModule'));
    expect(order.indexOf('RabbitMQModule')).toBeGreaterThan(order.indexOf('RedisModule'));
  });
});
