import { userRedisKeys } from '../user-redis-keys.utility';

describe('userRedisKeys', () => {
  const now = new Date('2026-12-12T10:30:00.000Z');

  it('lists the pick lease, the day counters of the last 3 UTC days and the last 2 hourly counters', () => {
    const keys = userRedisKeys('u1', now);
    expect(keys).toContain('highlight:pick-lease:u1');
    expect(keys).toContain('claw:highlight:probes:2026-12-12:u1');
    expect(keys).toContain('claw:highlight:probes:2026-12-10:u1');
    expect(keys).toContain('claw:live:media-link:describe:2026-12-11:u1');
    expect(keys).toContain('claw:live:media-link:fetch:2026-12-12:u1');
    expect(keys).toContain('claw:live:media-link:bytes:2026-12-12:u1');
    const hour = Math.floor(now.getTime() / 3_600_000);
    expect(keys).toContain(`live:sessions:hour:u1:${String(hour)}`);
    expect(keys).toContain(`live:sessions:hour:u1:${String(hour - 1)}`);
    expect(keys).toHaveLength(1 + 3 * 4 + 2);
  });

  it('only ever names the given user: another id never appears', () => {
    const keys = userRedisKeys('u1', now);
    expect(keys.every((key) => key.includes('u1'))).toBe(true);
    expect(userRedisKeys('u2', now).some((key) => key.includes('u1'))).toBe(false);
  });
});
