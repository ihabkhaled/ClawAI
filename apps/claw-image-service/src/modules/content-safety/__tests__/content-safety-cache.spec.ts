import { describe, expect, it } from 'vitest';

import { ContentSafetyVerdictKind } from '../enums/content-safety.enums';
import { ContentSafetyCache } from '../services/content-safety-cache.service';
import type { ContentSafetyVerdict } from '../types/content-safety.types';

const ALLOWED: ContentSafetyVerdict = { kind: ContentSafetyVerdictKind.ALLOWED };
const LIMITS = { maxEntries: 3, ttlMs: 60_000 };

describe('ContentSafetyCache', () => {
  it('forgets an answer once its time is up', () => {
    let now = 1_000;
    const cache = new ContentSafetyCache(() => now);
    cache.put('a', ALLOWED, LIMITS);

    now += LIMITS.ttlMs - 1;
    expect(cache.get('a')).toEqual(ALLOWED);
    now += 1;
    expect(cache.get('a')).toBeUndefined();
  });

  it('drops the oldest answer when it is full', () => {
    const cache = new ContentSafetyCache();
    for (let index = 0; index < LIMITS.maxEntries; index += 1)
      cache.put(`k${String(index)}`, ALLOWED, LIMITS);

    cache.put('newest', ALLOWED, LIMITS);

    expect(cache.get('k0')).toBeUndefined();
    expect(cache.get('newest')).toEqual(ALLOWED);
  });

  it('trims down to a cap an admin lowered', () => {
    const cache = new ContentSafetyCache();
    for (const key of ['a', 'b', 'c']) cache.put(key, ALLOWED, LIMITS);

    cache.put('d', ALLOWED, { ...LIMITS, maxEntries: 2 });

    expect(cache.get('b')).toBeUndefined();
    expect(cache.get('c')).toEqual(ALLOWED);
    expect(cache.get('d')).toEqual(ALLOWED);
  });

  it('lets a failed shared call be tried again', async () => {
    const cache = new ContentSafetyCache();
    await cache.shared('a', () => Promise.reject(new Error('down'))).catch(() => undefined);

    await expect(cache.shared('a', () => Promise.resolve(ALLOWED))).resolves.toEqual(ALLOWED);
  });
});
