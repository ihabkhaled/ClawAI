import type { StoredSettingRow } from '@claw/shared-settings';

import type { RedisService } from '../../../../infrastructure/redis/redis.service';
import {
  createLoadedSettingsReader,
  storedRow,
} from '../../../tunable-settings/__tests__/support/settings-reader.helper';

type Stored = { value: string; expiresAt: number };

/** Longer than any limiter timeout a test uses: stands for a Redis that never answers in time. */
export const never = <T>(): Promise<T> => new Promise<T>(() => undefined);

/** An in-memory Redis. `evalScript` does what INCIDENT_BUDGET_SCRIPT does; the Lua itself needs a live Redis. */
export class FakeRedis {
  readonly store = new Map<string, Stored>();
  readonly ttls = new Map<string, number>();

  async evalScript(
    _script: string,
    keys: readonly string[],
    args: readonly string[],
  ): Promise<unknown> {
    for (const [index, key] of keys.entries()) {
      const [cost = 0, limit = 0, window = 0] = args
        .slice(index * 3, index * 3 + 3)
        .map((value) => Number(value));
      const live = this.live(key);
      const count = Number(live?.value ?? 0) + cost;
      const expiresAt = live?.expiresAt ?? Date.now() + window * 1000;
      this.store.set(key, { value: String(count), expiresAt });
      if (count > limit) {
        return [index + 1, Math.ceil((expiresAt - Date.now()) / 1000), index + 1];
      }
    }
    return [0, 0, keys.length];
  }

  async setNxEx(key: string, value: string, ttlSeconds: number): Promise<boolean> {
    if (this.live(key) !== undefined) return false;
    await this.set(key, value, ttlSeconds);
    return true;
  }

  async set(key: string, value: string, ttlSeconds: number): Promise<void> {
    this.ttls.set(key, ttlSeconds);
    this.store.set(key, { value, expiresAt: Date.now() + ttlSeconds * 1000 });
  }

  async get(key: string): Promise<string | null> {
    return this.live(key)?.value ?? null;
  }

  /** Read and delete in one step, as Redis GETDEL does: nothing may run between the two. */
  async getDel(key: string): Promise<string | null> {
    const value = this.live(key)?.value ?? null;
    this.store.delete(key);
    return value;
  }

  private live(key: string): Stored | undefined {
    const found = this.store.get(key);
    return found !== undefined && found.expiresAt > Date.now() ? found : undefined;
  }
}

export function asRedis(fake: Partial<RedisService> | FakeRedis): RedisService {
  return fake as never;
}

/** A loaded settings reader with some keys changed, for example `{ 'incident.requestsPerKey': 2 }`. */
export function settingsWith(
  values: Record<string, number> = {},
): ReturnType<typeof createLoadedSettingsReader> {
  const rows: StoredSettingRow[] = Object.entries(values).map(([key, value]) =>
    storedRow(key, String(value)),
  );
  return createLoadedSettingsReader(async () => rows);
}
