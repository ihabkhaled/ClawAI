/** The sign-in feed the security watchdog reads (ADR-283): a capped Redis list, newest first. */
export const SECURITY_ACTIVITY_SEQUENCE_KEY = 'auth:security-activity:seq';
export const SECURITY_ACTIVITY_LIST_KEY = 'auth:security-activity';
export const SECURITY_ACTIVITY_MAX_ENTRIES = 5000;
export const SECURITY_ACTIVITY_TTL_SECONDS = 7 * 24 * 60 * 60;
export const SECURITY_ACTIVITY_PAGE_SIZE = 500;
/** Keeps the hash of an address from matching the same hash made anywhere else. */
export const SECURITY_ACTIVITY_KEY_PURPOSE = 'security-activity';

/** Numbers and stores one entry in one step, so a reader never sees a number without its entry. */
export const SECURITY_ACTIVITY_PUSH_SCRIPT = `
local seq = redis.call('INCR', KEYS[1])
redis.call('LPUSH', KEYS[2], seq .. '|' .. ARGV[1])
redis.call('LTRIM', KEYS[2], 0, tonumber(ARGV[2]) - 1)
redis.call('EXPIRE', KEYS[2], tonumber(ARGV[3]))
return seq
`;

/**
 * The oldest page after ARGV[1], in one step so a new entry cannot shift the range being read.
 * Entries already trimmed away are skipped over rather than waited for.
 */
export const SECURITY_ACTIVITY_READ_SCRIPT = `
local head = tonumber(redis.call('GET', KEYS[1]) or '0')
local from = math.max(tonumber(ARGV[1]), head - redis.call('LLEN', KEYS[2]))
if from >= head then return {head, {}} end
local top = math.min(head, from + tonumber(ARGV[2]))
return {head, redis.call('LRANGE', KEYS[2], head - top, head - from - 1)}
`;
