// A token reservation is settled against the day, week and month it was taken in, once. Runs in memory; with
// TOKEN_HOLD_REDIS_URL set it runs the real Lua against that THROWAWAY Redis (it is flushed).
import Redis from 'ioredis';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createDefaultSettingsReader } from '../../tunable-settings/__tests__/support/settings-reader.helper';
import { QuotaService } from '../services/quota.service';
import { createMemoryQuotaRedis } from './support/memory-quota-redis.helper';

const REDIS_URL = process.env['TOKEN_HOLD_REDIS_URL'];
const LIMIT = 50_000;
const LATE = new Date('2026-12-22T23:58:00Z');
const NEXT_DAY = new Date('2026-12-23T00:02:00Z');

const real = REDIS_URL === undefined ? null : new Redis(REDIS_URL);

describe(`token reservations (${real === null ? 'in memory' : 'real Redis'})`, () => {
  let client: { get: (key: string) => Promise<string | null> };
  let service: QuotaService;
  const ledger = { addUsage: vi.fn() };
  const usage = { recordSettledUsage: vi.fn(), countSettledHolds: vi.fn() };

  beforeEach(async () => {
    vi.clearAllMocks();
    vi.useFakeTimers({ now: LATE, toFake: ['Date'] });
    await real?.flushdb();
    client = real ?? (createMemoryQuotaRedis().client as never);
    service = new QuotaService(
      { getClient: () => client, get: async (key: string) => client.get(key) } as never,
      ledger as never,
      usage as never,
      createDefaultSettingsReader(),
    );
  });
  afterEach(() => vi.useRealTimers());
  afterAll(async () => {
    await real?.quit();
  });

  const remaining = async (): Promise<number> =>
    (await service.getSnapshot('u1', { daily: LIMIT, weekly: null, monthly: null })).remaining;
  const used = async (window: string): Promise<number | undefined> =>
    (await service.getSnapshot('u1', { daily: LIMIT, weekly: null, monthly: null })).windows.find(
      (entry) => entry.window === window,
    )?.used;
  const finalize = (total: number, holdId?: string, estimate = 40_000) =>
    service.finalize({
      userId: 'u1',
      planId: null,
      reservationId: '',
      holdId,
      estimate,
      actualTotalTokens: total,
      inputTokens: total,
      outputTokens: 0,
      provider: 'GEMINI',
      model: 'm',
    });

  it('settles a job that ends after midnight against the day it was reserved on', async () => {
    await service.reserve('u1', LIMIT, 40_000, 'job-1');
    vi.setSystemTime(NEXT_DAY);

    await finalize(10_000, 'job-1');

    expect(await remaining()).toBe(LIMIT);
    expect(await used('WEEK')).toBe(10_000);
    expect(await used('MONTH')).toBe(10_000);
    expect(ledger.addUsage).toHaveBeenCalledWith(expect.objectContaining({ date: '2026-12-22' }));
    vi.setSystemTime(LATE);
    expect(await remaining()).toBe(LIMIT - 10_000);
  });

  it('gives a failed job back to the day it was reserved on, once', async () => {
    await service.reserve('u1', LIMIT, 40_000, 'job-1');
    vi.setSystemTime(NEXT_DAY);
    await service.reserve('u1', LIMIT, 5_000, 'job-2');

    await expect(service.release('u1', 40_000, 'job-1')).resolves.toBe(true);
    await expect(service.release('u1', 40_000, 'job-1')).resolves.toBe(false);

    expect(await remaining()).toBe(LIMIT - 5_000);
    expect(await used('WEEK')).toBe(5_000);
  });

  it('holds one reservation however often its id is reserved, and names it back', async () => {
    const first = await service.reserve('u1', LIMIT, 20_000, 'job-1');
    const second = await service.reserve('u1', LIMIT, 20_000, 'job-1');

    expect(first).toEqual({ ok: true, reservationId: 'job-1', estimate: 20_000 });
    expect(second).toEqual(first);
    expect(await remaining()).toBe(30_000);
  });

  it('settles one hold once, whoever comes first', async () => {
    await service.reserve('u1', LIMIT, 40_000, 'job-1');

    await expect(finalize(10_000, 'job-1')).resolves.toBe(true);
    await expect(finalize(10_000, 'job-1')).resolves.toBe(false);
    await expect(service.release('u1', 40_000, 'job-1')).resolves.toBe(false);

    expect(await remaining()).toBe(LIMIT - 10_000);
    expect(ledger.addUsage).toHaveBeenCalledTimes(1);
  });

  it('refuses past the day limit and holds nothing', async () => {
    await expect(service.reserve('u1', LIMIT, 50_001, 'big')).resolves.toMatchObject({
      ok: false,
      reason: 'QUOTA_EXCEEDED',
      snapshot: { used: 0, remaining: LIMIT },
    });
    await expect(service.release('u1', 50_001, 'big')).resolves.toBe(false);
    expect(await remaining()).toBe(LIMIT);
  });

  it('never lets one user settle the hold of another', async () => {
    await service.reserve('u2', LIMIT, 40_000, 'job-1');

    await expect(service.release('u1', 40_000, 'job-1')).resolves.toBe(false);
    await expect(service.release('u2', 40_000, 'job-1')).resolves.toBe(true);
  });

  it('counts real usage in full when the hold itself is lost', async () => {
    await expect(finalize(10_000, 'gone')).resolves.toBe(true);

    expect(await remaining()).toBe(LIMIT - 10_000);
    expect(ledger.addUsage).toHaveBeenCalledTimes(1);
  });

  it('keeps the way of a caller that names no reservation', async () => {
    await service.reserve('u1', LIMIT, 40_000);
    await expect(finalize(10_000)).resolves.toBe(true);

    expect(await remaining()).toBe(LIMIT - 10_000);
  });

  it.runIf(real !== null)('lets every key of a hold expire', async () => {
    await service.reserve('u1', LIMIT, 40_000, 'job-1');
    await finalize(10_000, 'job-1');
    for (const key of (await real?.keys('*')) ?? []) {
      expect(await real?.ttl(key), key).toBeGreaterThan(0);
    }
  });
});
