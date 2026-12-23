import { NestFactory } from '@nestjs/core';
import { describe, expect, it, vi } from 'vitest';

vi.mock('../app/app.module', () => ({ AppModule: class {} }));
vi.mock('../app/config/app.config', () => ({ AppConfig: { get: () => ({ FILES_PORT: '4006' }) } }));

describe('shutdown', () => {
  // Without the hooks a deploy ends the process in the middle of the line, and nobody who waits for a conversion
  // gets an answer. In the image node is PID 1, where a re-sent SIGTERM does nothing, so it exits by itself.
  it('runs the shutdown hooks on SIGTERM and then exits by itself', async () => {
    const enableShutdownHooks = vi.fn();
    const listen = vi.fn().mockResolvedValue(undefined);
    const app = {
      get: vi.fn(() => ({})),
      useLogger: vi.fn(),
      use: vi.fn(),
      useBodyParser: vi.fn(),
      setGlobalPrefix: vi.fn(),
      enableCors: vi.fn(),
      enableShutdownHooks,
      listen,
    };
    const create = vi.spyOn(NestFactory, 'create').mockResolvedValue(app as never);

    await import('../main');
    await vi.waitFor(() => {
      expect(listen).toHaveBeenCalled();
    });

    expect(create.mock.calls[0]?.[1]).toMatchObject({ forceCloseConnections: true });
    expect(enableShutdownHooks).toHaveBeenCalledWith(['SIGTERM', 'SIGINT'], {
      useProcessExit: true,
    });
  });
});
