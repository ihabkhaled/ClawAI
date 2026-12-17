import { vi } from 'vitest';

import {
  createLoadedSettingsReader,
  storedRow,
} from '../../../tunable-settings/__tests__/support/settings-reader.helper';
import { vendorSwitchOf } from '../../constants/vendor-platform-switch.constants';
import { type VendorPlatform } from '../../enums/platform-read-kind.enum';
import { VendorReadSettingsService } from '../../services/vendor-read-settings.service';
import type { RedisService } from '../../../../infrastructure/redis/redis.service';

/** Made-up, not shaped like any real key. */
export const FAKE_KEY = 'fake-credential-1';

/** An in-memory stand-in for the counter commands: each add is atomic, as it is in Redis. */
export class FakeRedis {
  readonly counters = new Map<string, number>();
  down = false;

  addToCounterBounded = vi.fn(async (key: string, delta: number): Promise<number> => {
    if (this.down) {
      throw new Error('Redis command timed out');
    }
    const next = (this.counters.get(key) ?? 0) + delta;
    this.counters.set(key, next);
    return next;
  });

  asService(): RedisService {
    return this as unknown as RedisService;
  }

  total(prefix: string): number {
    return [...this.counters.entries()]
      .filter(([key]) => key.includes(prefix))
      .reduce((sum, [, value]) => sum + value, 0);
  }
}

type SettingValues = Partial<Record<string, string>>;

/** A settings service over a real reader whose table holds `values` (key to canonical text). */
export async function settingsServiceOf(values: SettingValues): Promise<VendorReadSettingsService> {
  const rows = Object.entries(values).map(([key, value]) => storedRow(key, value as string));
  return new VendorReadSettingsService(await createLoadedSettingsReader(async () => rows));
}

/** Switches the given platforms on and sets the given caps (micro-USD). */
export function switchesOn(
  platforms: readonly VendorPlatform[],
  caps: SettingValues = {},
): SettingValues {
  return {
    ...Object.fromEntries(platforms.map((p) => [vendorSwitchOf(p).key, 'true'])),
    ...caps,
  };
}

/** A search provider row as the repository returns it. */
export function providerRow(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 'prov-1',
    name: 'Row one',
    kind: 'ACTOR_RUN',
    baseUrl: 'https://api.apify.com',
    encryptedSecret: 'sealed',
    enabled: true,
    status: 'ACTIVE',
    priority: 100,
    publicConfig: {},
    timeoutMs: 60_000,
    purpose: 'PLATFORM_READ',
    deepResearchOnly: true,
    costMicroUsdPerCall: null,
    creditExhaustedAt: null,
    archivedAt: null,
    ...over,
  };
}

/** A JSON answer; a new Response each time so one mock can serve several calls. */
export function jsonResponse(value: unknown, status = 200): Response {
  return new Response(JSON.stringify(value), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}
