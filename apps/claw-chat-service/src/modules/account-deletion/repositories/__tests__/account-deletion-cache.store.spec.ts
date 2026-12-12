import { AccountDeletionCacheStore } from '../account-deletion-cache.store';

function buildStore(removed = 1) {
  const client = { del: vi.fn().mockResolvedValue(removed) };
  const redis = { getClient: () => client };
  return { client, store: new AccountDeletionCacheStore(redis as never) };
}

describe('Chat AccountDeletionCacheStore', () => {
  it('removes the five per-thread keys of every thread', async () => {
    const { client, store } = buildStore(5);

    await store.deleteThreadKeys(['thread-a']);

    const keys = client.del.mock.calls.flat();
    expect(keys).toEqual([
      'claw:chat:seq:thread-a',
      'claw:chat:replay:thread-a',
      'claw:chat:narration:thread-a',
      'claw:chat:run:thread-a',
      'claw:chat:stop-carry:thread-a',
    ]);
  });

  it('removes only the keys of the given user', async () => {
    const { client, store } = buildStore();

    await store.deleteUserKeys('user-1');

    const keys = client.del.mock.calls.flat() as string[];
    expect(keys).toContain('claw:chat:gen-concurrency:user-1');
    expect(keys).toContain('claw:chat:abuse:SSRF_REFUSED:user-1');
    expect(keys.every((key) => key.endsWith(':user-1'))).toBe(true);
  });

  it('splits a large list into bounded DEL calls and adds up the removals', async () => {
    const { client, store } = buildStore(100);
    const threadIds = Array.from({ length: 50 }, (_unused, index) => `t${String(index)}`);

    const removed = await store.deleteThreadKeys(threadIds);

    expect(client.del).toHaveBeenCalledTimes(3);
    expect(client.del.mock.calls.every((call) => call.length <= 100)).toBe(true);
    expect(removed).toBe(300);
  });

  it('does nothing for no threads', async () => {
    const { client, store } = buildStore();
    expect(await store.deleteThreadKeys([])).toBe(0);
    expect(client.del).not.toHaveBeenCalled();
  });

  it('lets a Redis failure through so the broker retries', async () => {
    const { client, store } = buildStore();
    client.del.mockRejectedValue(new Error('redis down'));

    await expect(store.deleteUserKeys('user-1')).rejects.toThrow('redis down');
  });
});
