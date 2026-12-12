import { type Mock, vi } from 'vitest';
import type { CachedSettingsReader } from '@claw/shared-settings';

import { RedisService } from '../../../../infrastructure/redis/redis.service';
import { type RedisClientPort } from '../../../../infrastructure/redis/types/redis-client.types';
import { chatSettingsRegistry } from '../../../tunable-settings/settings/chat.settings';
import {
  createDefaultSettingsReader,
  createLoadedSettingsReader,
  createSettingsReader,
  storedRow,
} from '../../../tunable-settings/__tests__/support/settings-reader.helper';
import {
  GENERATION_CONCURRENCY_ACQUIRE_LUA,
  GENERATION_CONCURRENCY_KEY_PREFIX,
  GENERATION_CONCURRENCY_RELEASE_LUA,
} from '../../constants/generation-concurrency.constants';
import { GenerationConcurrencyService } from '../generation-concurrency.service';

// What the old constants held: the cap env default was 10, the slot TTL constant 600_000 ms.
const OLD_MAX_PER_USER = 10;
const OLD_SLOT_TTL_MS = 600_000;
const { generationConcurrencyMaxPerUser: MAX_KEY, generationConcurrencySlotTtlMs: TTL_KEY } =
  chatSettingsRegistry.settings;

function build(settings: CachedSettingsReader = createDefaultSettingsReader()): {
  service: GenerationConcurrencyService;
  evalMock: Mock;
} {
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
  return {
    service: new GenerationConcurrencyService(new RedisService(client), settings),
    evalMock,
  };
}

describe('GenerationConcurrencyService (pentest findings 2026-12-05 §3)', () => {
  it('acquire sends the key, TTL and the default cap, and reports a taken slot', async () => {
    const { service, evalMock } = build();
    evalMock.mockResolvedValue([1, 1]);
    const slot = await service.acquire('user-1');
    expect(slot.acquired).toBe(true);
    expect(typeof slot.slotId).toBe('string');
    const [script, keyCount, key, , ttl, max, slotId] = evalMock.mock.calls[0] as unknown[];
    expect(script).toBe(GENERATION_CONCURRENCY_ACQUIRE_LUA);
    expect(keyCount).toBe(1);
    expect(key).toBe(`${GENERATION_CONCURRENCY_KEY_PREFIX}user-1`);
    expect(ttl).toBe(String(OLD_SLOT_TTL_MS));
    expect(max).toBe(String(OLD_MAX_PER_USER));
    expect(slotId).toBe(slot.slotId);
  });

  it('acquire refuses once the script reports the user is already at the cap', async () => {
    const { service, evalMock } = build();
    evalMock.mockResolvedValue([0, OLD_MAX_PER_USER]);
    const slot = await service.acquire('user-1');
    expect(slot.acquired).toBe(false);
  });

  it('sends the stored per-user cap and slot TTL, read at the moment of each call', async () => {
    let rows = [storedRow(MAX_KEY.key, '3'), storedRow(TTL_KEY.key, '120000')];
    const settings = await createLoadedSettingsReader(async () => rows);
    const { service, evalMock } = build(settings);
    evalMock.mockResolvedValue([1, 1]);

    await service.acquire('user-1');
    const [, , , , firstTtl, firstMax] = evalMock.mock.calls[0] as unknown[];
    expect(firstMax).toBe('3');
    expect(firstTtl).toBe('120000');

    // The same service, no restart: the next acquire carries the new stored value.
    rows = [storedRow(MAX_KEY.key, '7', 2), storedRow(TTL_KEY.key, '120000')];
    await settings.refresh();
    await service.acquire('user-1');
    const [, , , , , secondMax] = evalMock.mock.calls[1] as unknown[];
    expect(secondMax).toBe('7');
  });

  it('serves the defaults when the registry cannot be read, and does not throw', async () => {
    const settings = createSettingsReader(async () => {
      throw new Error('database unavailable');
    });
    await settings.refresh();
    const { service, evalMock } = build(settings);
    evalMock.mockResolvedValue([1, 1]);
    await expect(service.acquire('user-1')).resolves.toMatchObject({ acquired: true });
    const [, , , , ttl, max] = evalMock.mock.calls[0] as unknown[];
    expect(max).toBe(String(OLD_MAX_PER_USER));
    expect(ttl).toBe(String(OLD_SLOT_TTL_MS));
  });

  it('serves the defaults when the reader itself throws', async () => {
    const broken = {
      get: () => {
        throw new Error('reader broken');
      },
    } as unknown as CachedSettingsReader;
    const { service, evalMock } = build(broken);
    evalMock.mockResolvedValue([1, 1]);
    await service.acquire('user-1');
    const [, , , , ttl, max] = evalMock.mock.calls[0] as unknown[];
    expect(max).toBe(String(OLD_MAX_PER_USER));
    expect(ttl).toBe(String(OLD_SLOT_TTL_MS));
  });

  it('falls back to the default for a stored value outside the bounds (51 is above 50)', async () => {
    const settings = await createLoadedSettingsReader(async () => [storedRow(MAX_KEY.key, '51')]);
    const { service, evalMock } = build(settings);
    evalMock.mockResolvedValue([1, 1]);
    await service.acquire('user-1');
    const [, , , , , max] = evalMock.mock.calls[0] as unknown[];
    expect(max).toBe(String(OLD_MAX_PER_USER));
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
