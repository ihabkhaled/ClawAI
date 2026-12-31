import type Redis from 'ioredis';
import { describe, expect, it, vi } from 'vitest';

import { RedisService } from '../redis.service';

const client = {
  get: vi.fn(async () => 'v'),
  set: vi.fn(async () => 'OK'),
  del: vi.fn(async () => 1),
  quit: vi.fn(async () => 'OK'),
};

describe('RedisService', () => {
  it('passes reads and writes through, adding the expiry only when asked', async () => {
    const service = new RedisService(client as unknown as Redis);

    expect(service.getClient()).toBe(client);
    expect(await service.get('k')).toBe('v');
    await service.set('k', 'v');
    expect(client.set).toHaveBeenLastCalledWith('k', 'v');
    await service.set('k', 'v', 60);
    expect(client.set).toHaveBeenLastCalledWith('k', 'v', 'EX', 60);
    await service.del('k');
    expect(client.del).toHaveBeenCalledWith('k');
    await service.onModuleDestroy();
    expect(client.quit).toHaveBeenCalledOnce();
  });
});
