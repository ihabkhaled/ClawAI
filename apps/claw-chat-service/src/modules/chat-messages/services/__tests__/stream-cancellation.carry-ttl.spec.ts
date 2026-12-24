import { describe, expect, it, vi } from 'vitest';

import { StreamCancellationService } from '../stream-cancellation.service';

/**
 * A browser tester pressed Stop while routing was still reading the message; 24 seconds later the turn
 * reached this service and ran to the end, because the carried Stop had lasted 20 seconds. Routing's
 * reading alone may take 25 (FILE_WORK_LOOK_MAX_MS), and the queue comes after it.
 */
describe('a Stop carried to the answer that follows', () => {
  function service(): { running: StreamCancellationService; set: ReturnType<typeof vi.fn> } {
    const set = vi.fn(async () => 'OK');
    const redis = { set, del: async () => 0, eval: async () => 1 };
    const subscriber = { onMessage: vi.fn(), onReady: vi.fn(), subscribe: vi.fn() };
    return {
      running: new StreamCancellationService(redis as never, subscriber as never),
      set,
    };
  }

  it('outlasts a routing read of 25 seconds and the wait for its turn', () => {
    const { running, set } = service();

    running.carryStop('thread-1');

    const [, , mode, seconds] = set.mock.calls[0] as [string, string, string, number];
    expect(mode).toBe('EX');
    expect(seconds).toBeGreaterThanOrEqual(90);
  });
});
