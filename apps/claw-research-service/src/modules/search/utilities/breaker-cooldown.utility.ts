import {
  SEARCH_BREAKER_COOLDOWN_MS,
  SEARCH_BREAKER_QUOTA_COOLDOWN_MS,
  SEARCH_PAYMENT_REQUIRED_STATUS,
  SEARCH_TOO_MANY_REQUESTS_STATUS,
} from '../../../common/constants/search.constants';
import type { ProviderHealthState } from '../types/search-provider-health.types';

type SharedBreaker = Pick<ProviderHealthState, 'openedAt' | 'cooldownMs'>;

/**
 * How long the breaker stays open after this failure. A running long cool-down is not shortened by
 * a late failure of a call that was already in flight; a failed probe decides afresh.
 */
export function breakerCooldownOf(
  state: SharedBreaker,
  httpStatus: number | null,
  failedProbe: boolean,
  now: number,
): number {
  const spent =
    httpStatus === SEARCH_PAYMENT_REQUIRED_STATUS ||
    (failedProbe && httpStatus === SEARCH_TOO_MANY_REQUESTS_STATUS);
  const cooldown = spent ? SEARCH_BREAKER_QUOTA_COOLDOWN_MS : SEARCH_BREAKER_COOLDOWN_MS;
  const stillCooling = !failedProbe && now - state.openedAt < state.cooldownMs;
  return stillCooling ? Math.max(cooldown, state.cooldownMs) : cooldown;
}

/** The Redis value: `openedAt`, or `openedAt:cooldownMs` when the cool-down is not the short one. */
export function sharedBreakerValue({ openedAt, cooldownMs }: SharedBreaker): string {
  return cooldownMs === SEARCH_BREAKER_COOLDOWN_MS
    ? String(openedAt)
    : `${String(openedAt)}:${String(cooldownMs)}`;
}

/** Reads that value back; null when it is not one. The cool-down is never longer than the quota one. */
export function parseSharedBreaker(raw: string | null | undefined): SharedBreaker | null {
  const [openedText, cooldownText] = (raw ?? '').split(':');
  const openedAt = Number(openedText === '' ? Number.NaN : openedText);
  const cooldownMs = Number(cooldownText ?? SEARCH_BREAKER_COOLDOWN_MS);
  return Number.isFinite(openedAt) && Number.isFinite(cooldownMs)
    ? { openedAt, cooldownMs: Math.min(cooldownMs, SEARCH_BREAKER_QUOTA_COOLDOWN_MS) }
    : null;
}
