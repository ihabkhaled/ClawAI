import { type Mock, vi } from 'vitest';

import { RedisService } from '../../../../infrastructure/redis/redis.service';
import { type RedisClientPort } from '../../../../infrastructure/redis/types/redis-client.types';
import {
  GENERATION_CONCURRENCY_ACQUIRE_LUA,
  GENERATION_CONCURRENCY_KEY_PREFIX,
  GENERATION_CONCURRENCY_MAX_PER_USER_DEFAULT,
  GENERATION_CONCURRENCY_MAX_PER_USER_ENV,
  GENERATION_CONCURRENCY_RELEASE_LUA,
} from '../../constants/generation-concurrency.constants';
import { GenerationConcurrencyService } from '../generation-concurrency.service';

function build(): { service: GenerationConcurrencyService; evalMock: Mock } {
  const evalMock = vi.fn();
  const client: RedisClientPort = {
    ping: vi.fn(),
    get: vi.fn(),
    set: vi.fn(),
    del: vi.fn(),
    eval: evalMock,
    evalRuntimeV2: vi.fn(),
    disconnect: vi.fn(),
    quit: vi.fn(),
    lrange: vi.fn(),
  };
  return { service: new GenerationConcurrencyService(new RedisService(client)), evalMock };
}

describe('GenerationConcurrencyService (pentest findings 2026-12-05 §3)', () => {
  const originalEnv = process.env[GENERATION_CONCURRENCY_MAX_PER_USER_ENV];

  afterEach(() => {
    if (originalEnv === undefined) {
      Reflect.deleteProperty(process.env, GENERATION_CONCURRENCY_MAX_PER_USER_ENV);
    } else {
      process.env[GENERATION_CONCURRENCY_MAX_PER_USER_ENV] = originalEnv;
    }
  });

  it('acquire sends the key, TTL and the default cap, and reports a taken slot', async () => {
    const { service, evalMock } = build();
    evalMock.mockResolvedValue([1, 1]);
    const slot = await service.acquire('user-1');
    expect(slot.acquired).toBe(true);
    expect(typeof slot.slotId).toBe('string');
    const [script, keyCount, key, , , max, slotId] = evalMock.mock.calls[0] as unknown[];
    expect(script).toBe(GENERATION_CONCURRENCY_ACQUIRE_LUA);
    expect(keyCount).toBe(1);
    expect(key).toBe(`${GENERATION_CONCURRENCY_KEY_PREFIX}user-1`);
    expect(max).toBe(String(GENERATION_CONCURRENCY_MAX_PER_USER_DEFAULT));
    expect(slotId).toBe(slot.slotId);
  });

  it('acquire refuses once the script reports the user is already at the cap', async () => {
    const { service, evalMock } = build();
    evalMock.mockResolvedValue([0, GENERATION_CONCURRENCY_MAX_PER_USER_DEFAULT]);
    const slot = await service.acquire('user-1');
    expect(slot.acquired).toBe(false);
  });

  it('reads the per-user cap from the env override at construction time', async () => {
    process.env[GENERATION_CONCURRENCY_MAX_PER_USER_ENV] = '3';
    const { service, evalMock } = build();
    evalMock.mockResolvedValue([1, 1]);
    await service.acquire('user-1');
    const [, , , , , max] = evalMock.mock.calls[0] as unknown[];
    expect(max).toBe('3');
  });

  it('an invalid env override falls back to the default', async () => {
    process.env[GENERATION_CONCURRENCY_MAX_PER_USER_ENV] = 'not-a-number';
    const { service, evalMock } = build();
    evalMock.mockResolvedValue([1, 1]);
    await service.acquire('user-1');
    const [, , , , , max] = evalMock.mock.calls[0] as unknown[];
    expect(max).toBe(String(GENERATION_CONCURRENCY_MAX_PER_USER_DEFAULT));
  });

  it('fails OPEN (allows the call) when Redis is unreachable', async () => {
    const { service, evalMock } = build();
    evalMock.mockRejectedValue(new Error('redis down'));
    const slot = await service.acquire('user-1');
    expect(slot.acquired).toBe(true);
    expect(typeof slot.slotId).toBe('string');
  });

  it('release sends the key and the slot id', async () => {
    const { service, evalMock } = build();
    evalMock.mockResolvedValue(1);
    await service.release('user-1', 'slot-123');
    expect(evalMock).toHaveBeenCalledWith(
      GENERATION_CONCURRENCY_RELEASE_LUA,
      1,
      `${GENERATION_CONCURRENCY_KEY_PREFIX}user-1`,
      'slot-123',
    );
  });

  it('release never throws when Redis is unreachable', async () => {
    const { service, evalMock } = build();
    evalMock.mockRejectedValue(new Error('redis down'));
    await expect(service.release('user-1', 'slot-123')).resolves.toBeUndefined();
  });
});
