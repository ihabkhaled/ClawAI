import type { HighlightPickLeasePort } from '../../../contracts/ports/highlight-pick-lease.port';

/** A turn that never waits: the tests of one pick at a time do not need the lease. */
export const passThroughPickLease: HighlightPickLeasePort = {
  acquire: async () => () => Promise.resolve(),
};

/**
 * The few Redis commands the lease uses, with Redis's meaning: `SET key token PX ttl NX` sets only
 * an absent (or expired) key, and the release script deletes the key only for the token that set
 * it. `now` is the test's clock, so a TTL can be expired without waiting.
 */
export class FakeLeaseRedis {
  now = 0;
  readonly keys = new Map<string, { owner: string; expiresAt: number }>();
  failNext = false;

  async set(key: string, owner: string, _px: 'PX', ttlMs: number, _nx: 'NX'): Promise<'OK' | null> {
    if (this.failNext) {
      this.failNext = false;
      throw new Error('redis down');
    }
    const held = this.keys.get(key);
    if (held !== undefined && held.expiresAt > this.now) return null;
    this.keys.set(key, { owner, expiresAt: this.now + ttlMs });
    return 'OK';
  }

  async eval(_script: string, _keys: 1, key: string, owner: string): Promise<number> {
    if (this.keys.get(key)?.owner !== owner) return 0;
    this.keys.delete(key);
    return 1;
  }
}
