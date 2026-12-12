import { vi } from 'vitest';

import { RedisService } from '../redis.service';

describe('RedisService.delMany and scan', () => {
  it('deletes many keys in one call and skips the call for an empty list', async () => {
    const del = vi.fn().mockResolvedValue(2);
    const service = new RedisService({ del } as never);

    await expect(service.delMany(['a', 'b'])).resolves.toBe(2);
    await expect(service.delMany([])).resolves.toBe(0);
    expect(del).toHaveBeenCalledTimes(1);
    expect(del).toHaveBeenCalledWith('a', 'b');
  });

  it('runs one SCAN turn with MATCH and COUNT', async () => {
    const scan = vi.fn().mockResolvedValue(['17', ['k1', 'k2']]);
    const service = new RedisService({ scan } as never);

    await expect(service.scan('0', 'agent:x:*', 200)).resolves.toEqual({
      cursor: '17',
      keys: ['k1', 'k2'],
    });
    expect(scan).toHaveBeenCalledWith('0', 'MATCH', 'agent:x:*', 'COUNT', 200);
  });
});
