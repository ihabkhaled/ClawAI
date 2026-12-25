// Redis key builders and the Lua scripts backing atomic quota reservation.
//
// Every window is evaluated in ONE server-side script. Independent
// check-then-increment commands are not equivalent: two concurrent requests can
// both read "one slot left" and both pass. Lua runs to completion without
// interleaving, so the check and the increment are a single atomic step.
//
// Limit encoding, applied consistently everywhere:
//   -1  unlimited — not enforced, but still counted for reporting
//    0  disabled  — any positive amount is rejected
//   >0  the actual ceiling
// null/undefined never reaches Redis; the service maps it to -1 or 0 explicitly
// so the three meanings can never blur together.

export const QUOTA_UNLIMITED = -1;

// The two counter lifetimes are admin settings, not constants (rule 76):
// `auth.concurrencySlotTtlSeconds` (default 3600) and `auth.creditHoldTtlSeconds`
// (default 1800). They travel to the Lua script as ARGV 15 and 20.
//
// Each TTL is set ONLY when a counter is first created (the INCRBY that takes it
// from zero runs EXPIRE); later reserves and every adjust (SET ... KEEPTTL) leave
// it alone, so it is not refreshed on writes. A change therefore affects only
// counters created after it; counters already alive keep the lifetime they were
// given. The credit hold TTL must stay longer than the longest hold the sweeper
// can still reclaim, or the counter would reset to zero while money is still
// held; Postgres still bounds the total (the clamp reads `available` from the
// wallet, which is net of `reservedMicroUsd`), so the failure mode is a smaller
// safety margin rather than free money.

export function weightedQuotaKey(userId: string, window: string, periodKey: string): string {
  return `quota:w:${userId}:${window}:${periodKey}`;
}

export function providerCostKey(userId: string, monthKey: string): string {
  return `quota:cost:${userId}:${monthKey}`;
}

export function concurrencyKey(userId: string): string {
  return `quota:conc:${userId}`;
}

export function chatsKey(userId: string, dayKey: string): string {
  return `quota:chats:${userId}:${dayKey}`;
}

export function messagesKey(userId: string, dayKey: string): string {
  return `quota:msgs:${userId}:${dayKey}`;
}

export function featureUsageKey(userId: string, feature: string, periodKey: string): string {
  return `quota:feat:${userId}:${feature}:${periodKey}`;
}

// Outstanding PAYG holds against the perishable GRANT bucket, scoped to the
// period the grant belongs to. Period-scoped because the grant itself resets:
// a hold taken in one period must never be counted against the next one's
// allowance, and the key simply ages out with its period.
// A paid month is named by its start instant instead of the calendar month.
export function creditGrantHoldKey(userId: string, periodKey: string): string {
  return `quota:credit:grant:${userId}:${periodKey}`;
}

// Outstanding PAYG holds against the PURCHASED bucket. NOT period-scoped —
// purchased credit never expires, so a period key here would silently forget
// holds at every month boundary.
export function creditPurchasedHoldKey(userId: string): string {
  return `quota:credit:purchased:${userId}`;
}

// KEYS  1..9  day, week, month, providerCost, concurrency, chats, messages,
//             creditGrantHolds, creditPurchasedHolds
// ARGV  1..7  the matching limits for KEYS 1..7
//       8..11 weightedAmount, costAmount, chatsAmount, messagesAmount
//       12..15 dayTtl, weekTtl, monthTtl, concurrencyTtl
//       16..17 creditGrantLimit, creditPurchasedLimit
//       18..19 creditGrantAmount, creditPurchasedAmount
//       20    creditHoldTtl (the PURCHASED holds key; GRANT holds use monthTtl)
//       21    concurrencyAmount
//       22    creditGrantTtl (a paid month can end after the calendar month does)
// Returns { ok, window, current, limit } with the numbers as strings.
//
// The two credit windows are windows 8 and 9 rather than a second script
// (ADR-080). The loops were already generic over `i = 1..n` and the
// `amounts[i] > 0` guard means a non-PAYG request skips them for free — an
// extra Lua script would have meant two reservations that can disagree about
// whether a request was admitted.
//
// For the credit windows the ENCODING IS INVERTED relative to the token
// windows, and that is the load-bearing detail: the "limit" is the wallet's
// bucket BALANCE read from Postgres, and the counter is only the currently
// OUTSTANDING HOLDS. Settled spend is subtracted from the balance in Postgres,
// never accumulated in Redis, so losing the Redis tail costs a safety margin
// and not a balance. Prod Redis is RDB-only; a counter that had to survive
// forever would eventually hand out free money.
export const RESERVE_QUOTA_LUA = `
local weighted = tonumber(ARGV[8])
local costAmount = tonumber(ARGV[9])
local chatsAmount = tonumber(ARGV[10])
local messagesAmount = tonumber(ARGV[11])
local creditGrantAmount = tonumber(ARGV[18])
local creditPurchasedAmount = tonumber(ARGV[19])
local concurrencyAmount = tonumber(ARGV[21])

local limits = {
  tonumber(ARGV[1]), tonumber(ARGV[2]), tonumber(ARGV[3]), tonumber(ARGV[4]),
  tonumber(ARGV[5]), tonumber(ARGV[6]), tonumber(ARGV[7]),
  tonumber(ARGV[16]), tonumber(ARGV[17])
}
local amounts = {
  weighted, weighted, weighted, costAmount, concurrencyAmount,
  chatsAmount, messagesAmount, creditGrantAmount, creditPurchasedAmount
}
local names = {
  'DAY', 'WEEK', 'MONTH', 'PROVIDER_COST', 'CONCURRENCY', 'CHATS', 'MESSAGES',
  'CREDIT_GRANT', 'CREDIT_PURCHASED'
}
local ttls = {
  tonumber(ARGV[12]), tonumber(ARGV[13]), tonumber(ARGV[14]), tonumber(ARGV[14]),
  tonumber(ARGV[15]), tonumber(ARGV[12]), tonumber(ARGV[12]), tonumber(ARGV[22]),
  tonumber(ARGV[20])
}

-- Check every window BEFORE mutating any of them, so a rejection can never
-- leave a partial increment behind on an earlier window.
for i = 1, 9 do
  local limit = limits[i]
  if limit >= 0 and amounts[i] > 0 then
    local current = tonumber(redis.call('GET', KEYS[i]) or '0')
    if current + amounts[i] > limit then
      return { 0, names[i], tostring(current), tostring(limit) }
    end
  end
end

-- Counters advance even for unlimited windows: usage reporting and the
-- reconciliation job both need the real number, not a gap.
for i = 1, 9 do
  if amounts[i] > 0 then
    local total = redis.call('INCRBY', KEYS[i], amounts[i])
    if total == amounts[i] then
      redis.call('EXPIRE', KEYS[i], ttls[i])
    end
  end
end

return { 1, '', '0', '0' }
`;

// Signed adjustment, used for BOTH release (negative deltas) and
// estimate-to-actual reconciliation (either direction). One script instead of
// two keeps the clamping and TTL rules in a single place.
//
// Already generic over `#KEYS`, so extending the reservation from seven windows
// to nine needed no change here — only `buildAdjustArgv` grew, and the two
// credit deltas are applied by exactly the same clamped, TTL-preserving rules
// as every other window.
//
// Clamps at zero: a double release must never drive a counter negative, which
// would hand the user free quota — or, for the credit windows, free money.
//
// The EXISTS guard matters twice over. Writing to a missing key would recreate
// it without a TTL and leak the counter past its period; and when a period has
// rolled over between reserve and finalize, the old window is simply gone —
// charging the NEW period for the previous period's usage would be wrong.
export const ADJUST_QUOTA_LUA = `
for i = 1, #KEYS do
  local delta = tonumber(ARGV[i])
  if delta ~= 0 and redis.call('EXISTS', KEYS[i]) == 1 then
    local current = tonumber(redis.call('GET', KEYS[i]) or '0')
    local next = current + delta
    if next < 0 then next = 0 end
    redis.call('SET', KEYS[i], next, 'KEEPTTL')
  end
end
return 1
`;

/** What a token hold reads once it was settled, so a second settlement changes nothing. */
export const TOKEN_HOLD_SETTLED = 'settled';

/** One token reservation under the id its caller chose. */
export function tokenHoldKey(holdId: string): string {
  return `quota:hold:${holdId}`;
}

// Takes `estimate` tokens under a caller-chosen id. The hold and the counters are one step, so there is never a
// counted reservation nobody can name.
// KEYS  hold, day, week, month
// ARGV  estimate, dailyLimit, hold payload, holdTtl, dayTtl, weekTtl, monthTtl
// Returns { 1, payload } taken, { 2, payload } this id was held before, { 0, used } over the day limit.
export const RESERVE_TOKEN_HOLD_LUA = `
local held = redis.call('GET', KEYS[1])
if held then return { 2, held } end
local estimate = tonumber(ARGV[1])
local used = tonumber(redis.call('GET', KEYS[2]) or '0')
if used + estimate > tonumber(ARGV[2]) then return { 0, tostring(used) } end
for i = 2, 4 do
  if redis.call('INCRBY', KEYS[i], ARGV[1]) == estimate then
    redis.call('EXPIRE', KEYS[i], ARGV[i + 3])
  end
end
redis.call('SET', KEYS[1], ARGV[3], 'EX', ARGV[4])
return { 1, ARGV[3] }
`;

// Closes a hold and moves the counters of ITS day, week and month by ARGV[1]. The EXISTS and clamp rules are those
// of ADJUST_QUOTA_LUA: a period that is over is gone, and the next one never pays or gains for it.
// KEYS  hold, day, week, month
// Returns 1 when this call closed the hold, 0 when it was closed or is unknown.
export const SETTLE_TOKEN_HOLD_LUA = `
local held = redis.call('GET', KEYS[1])
if not held or held == '${TOKEN_HOLD_SETTLED}' then return 0 end
redis.call('SET', KEYS[1], '${TOKEN_HOLD_SETTLED}', 'KEEPTTL')
for i = 2, 4 do
  if redis.call('EXISTS', KEYS[i]) == 1 then
    local next = tonumber(redis.call('GET', KEYS[i]) or '0') + tonumber(ARGV[1])
    if next < 0 then next = 0 end
    redis.call('SET', KEYS[i], next, 'KEEPTTL')
  end
end
return 1
`;

export function tokenRefundMarkerKey(chargeRowId: string): string {
  return `quota:refunded:${chargeRowId}`;
}

// Takes `ARGV[1]` tokens off the day, week and month counters a call was counted in, ONCE: the marker is set in the same
// step, so a repeat of the refund, or two at once, cannot take them twice. The EXISTS and clamp rules are those of
// SETTLE_TOKEN_HOLD_LUA: a period that is over is gone, and the next one never gains for it; a counter never goes
// below zero.
// KEYS  marker, day, week, month
// ARGV  tokens, markerTtl
// Returns 1 when this call moved the counters, 0 when an earlier call had.
export const GIVE_BACK_TOKENS_LUA = `
if not redis.call('SET', KEYS[1], '1', 'NX', 'EX', ARGV[2]) then return 0 end
for i = 2, 4 do
  if redis.call('EXISTS', KEYS[i]) == 1 then
    local next = tonumber(redis.call('GET', KEYS[i]) or '0') - tonumber(ARGV[1])
    if next < 0 then next = 0 end
    redis.call('SET', KEYS[i], next, 'KEEPTTL')
  end
end
return 1
`;
