/**
 * Shared store for `@nestjs/throttler`'s `ThrottlerGuard`
 * (docs/11-runbooks/pentest-findings-2026-12-05-local-dos-resilience.md §1): without it NestJS's
 * default `ThrottlerStorageService` keeps the hit counter in process memory, so a service running
 * several replicas (chat-service runs 4 in production) gives each replica its own independent
 * budget — the effective limit behind a load balancer is up to N× the documented one.
 *
 * A sorted set per (throttler, key): member = a random hit id, score = that hit's own expiry
 * (now + ttl), mirroring the sliding-window semantics of the default in-memory store's
 * `incrementWithoutBlock` (count of hits still inside the window, not a fixed-bucket reset). A
 * second plain key records a block, when the caller configures a `blockDuration` (this repo's
 * services do not, today).
 */
export const REDIS_THROTTLER_KEY_PREFIX = 'claw:throttle:';
export const REDIS_THROTTLER_BLOCK_KEY_SUFFIX = ':blocked';

// KEYS[1] = hits sorted set, KEYS[2] = block flag. ARGV[1] = now (ms), ARGV[2] = ttl (ms),
// ARGV[3] = limit, ARGV[4] = blockDuration (ms, 0 = no blocking window), ARGV[5] = this hit's id.
// Returns {totalHits, isBlocked (0/1), timeToBlockExpireMs}.
export const REDIS_THROTTLER_INCREMENT_LUA = `
local hitsKey = KEYS[1]
local blockKey = KEYS[2]
local now = tonumber(ARGV[1])
local ttl = tonumber(ARGV[2])
local limit = tonumber(ARGV[3])
local blockDuration = tonumber(ARGV[4])
local hitId = ARGV[5]

local blockTtl = redis.call('PTTL', blockKey)
if blockTtl and blockTtl > 0 then
  local blockedTotal = redis.call('ZCARD', hitsKey)
  return {blockedTotal, 1, blockTtl}
end

redis.call('ZREMRANGEBYSCORE', hitsKey, '-inf', now)
local totalHits = redis.call('ZCARD', hitsKey)

if totalHits >= limit then
  local timeToBlockExpire = ttl
  if blockDuration > 0 then
    redis.call('SET', blockKey, '1', 'PX', blockDuration)
    timeToBlockExpire = blockDuration
  end
  return {totalHits + 1, 1, timeToBlockExpire}
end

redis.call('ZADD', hitsKey, now + ttl, hitId)
redis.call('PEXPIRE', hitsKey, ttl + 1000)
return {totalHits + 1, 0, 0}
`;
