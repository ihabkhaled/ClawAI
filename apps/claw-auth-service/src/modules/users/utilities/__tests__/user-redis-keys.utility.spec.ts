import { describe, expect, it } from 'vitest';
import {
  chatsKey,
  concurrencyKey,
  creditGrantHoldKey,
  creditPurchasedHoldKey,
  featureUsageKey,
  messagesKey,
  providerCostKey,
  weightedQuotaKey,
} from '../../../quota/constants/quota-redis.constants';
import { userRedisKeyPrefixes } from '../user-redis-keys.utility';

describe('userRedisKeyPrefixes', () => {
  const userId = 'cuser000000000000000001';
  const other = 'cuser000000000000000002';
  const keysOf = (id: string): string[] => [
    weightedQuotaKey(id, 'DAY', '2026-12-12'),
    providerCostKey(id, '2026-12'),
    concurrencyKey(id),
    chatsKey(id, '2026-12-12'),
    messagesKey(id, '2026-12-12'),
    featureUsageKey(id, 'WEB_SEARCH', '2026-12-12'),
    creditGrantHoldKey(id, '2026-12'),
    creditPurchasedHoldKey(id),
    `quota:${id}:2026-12-12`,
  ];

  it('covers every key the quota module writes for the user', () => {
    const prefixes = userRedisKeyPrefixes(userId);
    for (const key of keysOf(userId)) {
      expect(prefixes.some((prefix) => key.startsWith(prefix))).toBe(true);
    }
  });

  it('never matches the keys of another user', () => {
    const prefixes = userRedisKeyPrefixes(userId);
    for (const key of keysOf(other)) {
      expect(prefixes.some((prefix) => key.startsWith(prefix))).toBe(false);
    }
  });
});
