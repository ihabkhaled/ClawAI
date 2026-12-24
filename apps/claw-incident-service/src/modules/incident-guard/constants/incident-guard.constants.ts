// invariant(unit): seconds in an hour, the window of the key registration limit
export const INCIDENT_HOUR_SECONDS = 3600;
// invariant(unit): seconds in a day, the window of the event limits
export const INCIDENT_DAY_SECONDS = 86_400;

// invariant(math): the random part of Retry-After is one fifth of the wait; the wait itself is a setting
export const INCIDENT_RETRY_JITTER_DIVISOR = 5;

// invariant(wire-format): an IPv6 address has 8 groups
export const IPV6_GROUPS = 8;
// invariant(wire-format): one customer network is a /64, the first 4 groups
export const IPV6_NETWORK_GROUPS = 4;

/** Subject of a request whose peer has no usable address: they all share one counter. */
export const INCIDENT_UNKNOWN_ADDRESS = 'unknown';

/** Subject of the counters that cover the whole service. */
export const INCIDENT_GLOBAL_SUBJECT = 'all';

/** The only shape a stored nonce or challenge may have. Anything else is a store that cannot be trusted. */
export const INCIDENT_SHA256_PATTERN = /^[0-9a-f]{64}$/u;

/**
 * Charges every counter in one atomic step and stops at the first one over its limit.
 *
 * KEYS[i] is a counter; ARGV holds cost, limit and window seconds for each. The order is narrow to broad, so a caller
 * who is already over their own limit never spends the shared address or global budget of everyone else. A counter
 * always gets an expiry, also one that lost it. Reply: {index refused or 0, seconds left, counters charged}. The last
 * number lets the caller prove that every counter was really charged.
 */
export const INCIDENT_BUDGET_SCRIPT = [
  'for i = 1, #KEYS do',
  '  local base = (i - 1) * 3',
  '  local window = tonumber(ARGV[base + 3])',
  "  local count = redis.call('INCRBY', KEYS[i], ARGV[base + 1])",
  "  local ttl = redis.call('TTL', KEYS[i])",
  '  if ttl < 0 then',
  "    redis.call('EXPIRE', KEYS[i], window)",
  '    ttl = window',
  '  end',
  '  if count > tonumber(ARGV[base + 2]) then',
  '    return {i, ttl, i}',
  '  end',
  'end',
  'return {0, 0, #KEYS}',
].join('\n');
