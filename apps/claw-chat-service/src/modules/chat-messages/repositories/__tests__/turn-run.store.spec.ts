import { describe, expect, it, vi } from 'vitest';

import { TURN_RUN_LEASE_MS } from '../../constants/turn-run.constants';
import { TurnRunStore } from '../turn-run.store';

/** Redis with a clock: SET NX PX, and the owner-checked renew and delete. */
function redis() {
  const kept = new Map<string, { owner: string; until: number }>();
  const evalFailFast = vi.fn(async (script: string, [key = '']: string[], args: string[]) => {
    const [owner = '', ttl = '0'] = args;
    const held = kept.get(key);
    const alive = held !== undefined && held.until > Date.now();
    if (script.includes("'NX'")) {
      if (alive) {
        return 0;
      }
      kept.set(key, { owner, until: Date.now() + Number(ttl) });
      return 1;
    }
    if (!alive || held.owner !== owner) {
      return 0;
    }
    if (script.includes('PEXPIRE')) {
      held.until = Date.now() + Number(ttl);
    } else {
      kept.delete(key);
    }
    return 1;
  });
  return { evalFailFast };
}

describe('the one run of a routed turn', () => {
  it('is held as long as it lives, and free once it ends', async () => {
    vi.useFakeTimers();
    const shared = redis();
    const [here, there] = [new TurnRunStore(shared as never), new TurnRunStore(shared as never)];

    const end = await here.begin('row-1:t');
    await vi.advanceTimersByTimeAsync(TURN_RUN_LEASE_MS * 5);
    expect(await there.begin('row-1:t')).toBeNull();
    expect(await there.begin('row-1:newer')).not.toBeNull();

    await end?.();
    expect(await there.begin('row-1:t')).not.toBeNull();
    vi.useRealTimers();
  });

  it('is free again when its replica died', async () => {
    vi.useFakeTimers();
    const shared = redis();
    await new TurnRunStore(shared as never).begin('row-1:t');
    vi.clearAllTimers();

    vi.setSystemTime(Date.now() + TURN_RUN_LEASE_MS + 1);

    expect(await new TurnRunStore(shared as never).begin('row-1:t')).not.toBeNull();
    vi.useRealTimers();
  });

  it('answers the turn all the same when Redis is away', async () => {
    const down = { evalFailFast: vi.fn().mockRejectedValue(new Error('away')) };

    const end = await new TurnRunStore(down as never).begin('row-1:t');

    expect(end).not.toBeNull();
    await end?.();
  });
});
