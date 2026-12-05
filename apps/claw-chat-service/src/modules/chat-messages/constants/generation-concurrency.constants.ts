// Per-user cap on simultaneous in-flight AI generation calls
// (docs/11-runbooks/pentest-findings-2026-12-05-local-dos-resilience.md §3). Nothing bounded how many
// DIFFERENT, concurrently-issued generation calls one user could have running at once — only the
// token-quota $ budget and nginx's 100-connections-per-IP cap did, and neither is a concurrency limit.
//
// A Redis sorted-set slot per call, acquired at the same chokepoint every surface's provider call
// already passes through (`ChatExecutionManager.callProvider` / `streamCandidate`, rule 59), released
// on completion, error or cancel, with a TTL as the safety net for a replica that dies mid-call.
// Env-overridable so an operator can tune it without a deploy.
export const GENERATION_CONCURRENCY_MAX_PER_USER_ENV = 'MAX_CONCURRENT_GENERATIONS_PER_USER';

// Generous enough that a legitimate Compare/Consensus/Escalation run (several models fanned out in
// parallel for ONE user action) is never refused, tight enough to meaningfully bound a single
// compromised or careless account firing many distinct generations at once.
export const GENERATION_CONCURRENCY_MAX_PER_USER_DEFAULT = 10;

// Safety-net TTL: a slot older than this is reclaimed even if its holder never released it (a crashed
// replica, an unhandled rejection). Matches the other 600s provider ceilings already in this service
// (internal generate's hard ceiling, the workspace ai-actions nginx timeout).
export const GENERATION_CONCURRENCY_SLOT_TTL_MS = 600_000;

export const GENERATION_CONCURRENCY_KEY_PREFIX = 'claw:chat:gen-concurrency:';

export const GENERATION_CONCURRENCY_EXCEEDED_CODE = 'GENERATION_CONCURRENCY_LIMIT_EXCEEDED';

// The stored/logged English sentence. The user sees the translated
// `GENERATION_CONCURRENCY_EXCEEDED_MESSAGE_KEY` wherever the frontend renders it.
export const GENERATION_CONCURRENCY_EXCEEDED_MESSAGE =
  'You already have too many AI replies in progress. Wait for one to finish, then try again.';

export const GENERATION_CONCURRENCY_EXCEEDED_MESSAGE_KEY = 'chat.errors.concurrencyLimitExceeded';

// ── Redis Lua scripts ────────────────────────────────────────────────────────
//
// A sorted set per user: member = a random slot id, score = the slot's own expiry (now + TTL). Both
// scripts run on the single key they touch, so each is atomic with no read-modify-write race between
// two replicas acquiring at once.
//
// ACQUIRE: KEYS[1] = the user's slot set. ARGV[1] = now (ms), ARGV[2] = slot TTL (ms),
// ARGV[3] = max concurrent slots, ARGV[4] = this call's slot id.
// Returns {1, newCount} on success, {0, currentCount} when the user is already at the cap.
export const GENERATION_CONCURRENCY_ACQUIRE_LUA = `
local key = KEYS[1]
local now = tonumber(ARGV[1])
local ttl = tonumber(ARGV[2])
local limit = tonumber(ARGV[3])
local slotId = ARGV[4]
redis.call('ZREMRANGEBYSCORE', key, '-inf', now)
local count = redis.call('ZCARD', key)
if count >= limit then
  return {0, count}
end
redis.call('ZADD', key, now + ttl, slotId)
redis.call('PEXPIRE', key, ttl + 1000)
return {1, count + 1}
`;

// RELEASE: KEYS[1] = the user's slot set. ARGV[1] = the slot id taken by ACQUIRE. Removing a slot that
// already expired (or was never there) is a harmless no-op.
export const GENERATION_CONCURRENCY_RELEASE_LUA = `
redis.call('ZREM', KEYS[1], ARGV[1])
return 1
`;
