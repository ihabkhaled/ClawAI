/**
 * Zero data retention (F055, backend half).
 *
 * The coding agent sends `X-Claw-Zero-Retention: 1` on every request while the
 * user has zero data retention on (`apps/claw-coding-agent/src/core/
 * zero-retention.constants.ts`). Node lower-cases incoming header names.
 */
export const ZERO_RETENTION_HEADER = 'x-claw-zero-retention';

/** The only value that turns it on; anything else is an ordinary request. */
export const ZERO_RETENTION_HEADER_ON = '1';

/** What a purged message's `content` becomes. Non-empty: some providers reject an empty turn. */
export const ZERO_RETENTION_REDACTED_CONTENT = '[not retained: zero data retention]';

/**
 * Metadata keys a purged message keeps. Identifiers and error codes only —
 * never text. Everything else (reasoning, narration, research transcript,
 * progress summaries, file references) is dropped with the content.
 */
export const ZERO_RETENTION_KEPT_METADATA_KEYS: readonly string[] = [
  'runtimeV2',
  'sourceMessageId',
  'error',
  'errorCode',
  'errorMessageKey',
];

/** Redis marker: this chat turn (keyed by its user message id) must be purged when it ends. */
export const ZERO_RETENTION_TURN_KEY_PREFIX = 'chat:zero-retention:turn:';

/** Redis marker: this Runtime V2 run must be purged when it reaches a terminal state. */
export const ZERO_RETENTION_RUN_KEY_PREFIX = 'chat:zero-retention:run:';

/**
 * Marker lifetime. Longer than a Runtime V2 run's own TTL (1 h), so a run that
 * is still alive when it ends always finds its marker.
 */
export const ZERO_RETENTION_MARKER_TTL_SECONDS = 86_400;

/** Redis sorted set of private runs not yet known to be clean; the score is when to look at each one again. */
export const ZERO_RETENTION_OPEN_RUNS_KEY = 'chat:zero-retention:open-runs';

/** Redis lease of the arguments shown on a private run's permission card, while the card waits. */
export const ZERO_RETENTION_PREVIEW_KEY_PREFIX = 'chat:zero-retention:preview:';

// invariant(security): how long the card's arguments of a private run survive a server that died; the waiting server renews it.
export const ZERO_RETENTION_PREVIEW_LEASE_SECONDS = 15;
// invariant(security): a renewal well inside the lease, so one missed beat does not blank a waiting card.
export const ZERO_RETENTION_PREVIEW_RENEW_MS = 5_000;
// invariant(security): how long an ended private run's journal stays, so its client can still read the answer once.
export const ZERO_RETENTION_JOURNAL_KEEP_MS = 120_000;
// invariant(security): when a private run is looked at again; after its end that catches a row written during a Stop.
export const ZERO_RETENTION_RECHECK_MS = 60_000;
// invariant(security): private runs one sweep handles; the rest is due at the next one.
export const ZERO_RETENTION_SWEEP_BATCH = 100;

/** Ends a journal early and never extends it: a second end of the same run keeps the first deadline. */
export const ZERO_RETENTION_SHORTEN_SCRIPT = `
local left = redis.call('PTTL', KEYS[1])
if left == -1 or left > tonumber(ARGV[1]) then return redis.call('PEXPIRE', KEYS[1], ARGV[1]) end
return 0`;

/** Whether the run's state still exists and says it is working. */
export const ZERO_RETENTION_IS_ACTIVE_SCRIPT = `
if redis.call('HGET', KEYS[1], 'lifecycle') == 'active' then return 1 end
return 0`;

export const ZERO_RETENTION_TRACK_SCRIPT = `return redis.call('ZADD', KEYS[1], ARGV[1], ARGV[2])`;
export const ZERO_RETENTION_UNTRACK_SCRIPT = `return redis.call('ZREM', KEYS[1], ARGV[1])`;
export const ZERO_RETENTION_DUE_SCRIPT = `return redis.call('ZRANGEBYSCORE', KEYS[1], '-inf', ARGV[1], 'LIMIT', 0, ARGV[2])`;

/**
 * Terminal states that end a run for good. `paused` (credit ran out) is one:
 * nothing resumes a run, so keeping its transcript kept content for ever.
 */
export const ZERO_RETENTION_PURGE_STATUSES: readonly string[] = [
  'completed',
  'failed',
  'paused',
  'cancelled',
];
