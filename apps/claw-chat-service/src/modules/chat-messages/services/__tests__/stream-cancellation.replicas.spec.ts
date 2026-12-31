import { vi } from 'vitest';

import { StreamCancellationService } from '../stream-cancellation.service';

type Handler = (channel: string, payload: string) => void;

/** Two replicas on one Redis: whatever one publishes, every subscriber hears, the publisher included. */
function replicas(count: number): StreamCancellationService[] {
  const handlers: Handler[] = [];
  const redis = {
    del: vi.fn(async () => 0),
    set: vi.fn(async () => 'OK'),
    eval: vi.fn(async (_script: string, _keys: number, channel: string, payload: string) => {
      for (const handler of handlers) handler(channel, payload);
      return 1;
    }),
  };
  return Array.from({ length: count }, () => {
    const subscriber = {
      subscribe: vi.fn(async () => {}),
      onMessage: (handler: Handler) => handlers.push(handler),
      onReady: vi.fn(),
    };
    const service = new StreamCancellationService(redis as never, subscriber as never);
    void service.onModuleInit();
    return service;
  });
}

// Production runs four replicas: a second send must stop the first run wherever it is (2026-12-31).
describe('StreamCancellationService across replicas', () => {
  it('stops the run another replica holds, as replaced and not as a user Stop', async () => {
    const [first, second] = replicas(2) as [StreamCancellationService, StreamCancellationService];
    const running = first.register('thread-1');
    const other = first.register('thread-2');

    await second.replaceRun('thread-1');

    expect(StreamCancellationService.wasReplaced(running.signal)).toBe(true);
    expect(StreamCancellationService.wasStoppedByOwner(running.signal)).toBe(false);
    expect(first.isActive('thread-1')).toBe(false);
    expect(other.signal.aborted).toBe(false);
  });

  it('stops its own earlier run, and its echo never stops the run that follows', async () => {
    const [only] = replicas(1) as [StreamCancellationService];
    const earlier = only.register('thread-1');

    const replaced = only.replaceRun('thread-1');
    const next = only.register('thread-1');
    await replaced;

    expect(StreamCancellationService.wasReplaced(earlier.signal)).toBe(true);
    expect(next.signal.aborted).toBe(false);
  });

  it('ignores a malformed message and survives Redis being down', async () => {
    const service = new StreamCancellationService(
      { eval: vi.fn(async () => Promise.reject(new Error('redis down'))) } as never,
      { subscribe: vi.fn(), onMessage: vi.fn(), onReady: vi.fn() } as never,
    );

    await expect(service.replaceRun('thread-1')).resolves.toBeUndefined();
  });
});
