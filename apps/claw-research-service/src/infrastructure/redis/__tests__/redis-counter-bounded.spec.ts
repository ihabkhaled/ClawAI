import { vi } from 'vitest';

import { RedisService } from '../redis.service';

const clientReturning = (
  exec: () => Promise<unknown>,
): { multi: () => unknown; calls: string[] } => {
  const calls: string[] = [];
  const chain = {
    set: (...args: unknown[]) => {
      calls.push(`set:${args.join(',')}`);
      return chain;
    },
    incrby: (...args: unknown[]) => {
      calls.push(`incrby:${args.join(',')}`);
      return chain;
    },
    exec,
  };
  return { multi: () => chain, calls };
};

describe('RedisService.addToCounterBounded', () => {
  it('creates the counter with its expiry, adds the amount and returns the new total', async () => {
    const client = clientReturning(async () => [
      [null, 'OK'],
      [null, 700],
    ]);
    const service = new RedisService(client as never);

    await expect(service.addToCounterBounded('k', 700, 60, 1000)).resolves.toBe(700);
    expect(client.calls).toEqual(['set:k,0,EX,60,NX', 'incrby:k,700']);
  });

  it('refuses when the reply is not a number', async () => {
    const client = clientReturning(async () => [
      [null, 'OK'],
      [null, 'x'],
    ]);
    const service = new RedisService(client as never);

    await expect(service.addToCounterBounded('k', 1, 60, 1000)).rejects.toThrow('not a number');
  });

  it('refuses when Redis does not answer in time', async () => {
    vi.useFakeTimers();
    try {
      const client = clientReturning(() => new Promise(() => {}));
      const service = new RedisService(client as never);
      const result = service.addToCounterBounded('k', 1, 60, 500);
      const assertion = expect(result).rejects.toThrow('timed out after 500ms');
      await vi.advanceTimersByTimeAsync(600);
      await assertion;
    } finally {
      vi.useRealTimers();
    }
  });
});
