// One download per video per thread, across replicas (ADR-271).
import { vi } from 'vitest';

import type { RedisService } from '../../../../infrastructure/redis/redis.service';
import { MediaLinkClaimStore } from '../../repositories/media-link-claim.store';

describe('MediaLinkClaimStore', () => {
  const evalFailFast = vi.fn();
  const store = new MediaLinkClaimStore({ evalFailFast } as unknown as RedisService);

  beforeEach(() => {
    evalFailFast.mockReset();
  });

  it('claims one video of one thread, and answers what already holds it', async () => {
    evalFailFast.mockResolvedValueOnce(null).mockResolvedValueOnce('file-9');

    await expect(store.claim('thread-1', 'https://v.test/1')).resolves.toBeNull();
    await expect(store.claim('thread-1', 'https://v.test/1')).resolves.toBe('file-9');

    const [first, second] = evalFailFast.mock.calls.map(([, keys]) => (keys as string[])[0]);
    expect(first).toBe(second);
    expect(first).toContain('thread-1');
  });

  it('keeps the downloaded file id, and forgets a failed claim', async () => {
    await store.done('thread-1', 'https://v.test/1', 'file-9');
    await store.release('thread-1', 'https://v.test/1');

    expect(evalFailFast.mock.calls[0]?.[2]).toEqual(['file-9', expect.any(String)]);
    expect(evalFailFast.mock.calls[1]?.[0]).toContain('DEL');
  });

  it('throws when Redis cannot answer, so nothing paid is started', async () => {
    evalFailFast.mockRejectedValue(new Error('down'));

    await expect(store.claim('thread-1', 'https://v.test/1')).rejects.toThrow('down');
  });
});
