/**
 * Auto-response limits (ADR-282). The host helper (`infra/host/claw-watchdog-blocker.py`) enforces the
 * same duration and caps on its side; a test compares the two, so change them together.
 */
export const BLOCK_DURATION_MS = 24 * 60 * 60_000;
// invariant(security): the owner-set length of the account and device block behind an address (ADR-282).
export const ACCOUNT_BLOCK_DAYS = 7;
export const MAX_ACTIVE_BLOCKS = 100;
export const MAX_BLOCKS_PER_HOUR = 20;
export const HOUR_MS = 60 * 60_000;

/** An address that used the admin API (or signed in over ssh) this recently is never blocked. */
export const ADMIN_PROTECTION_MS = 7 * 24 * 60 * 60_000;
/** An address an admin unblocked is left alone this long: the admin's word beats the detector's. */
export const UNBLOCK_COOLDOWN_MS = 7 * 24 * 60 * 60_000;

/** Hostile requests are counted per address inside this window. */
export const CORROBORATION_WINDOW_MS = 15 * 60_000;
/** Distinct hostile requests needed before a signature or probe finding may block. */
export const CORROBORATION_MIN_REQUESTS = 3;
export const MAX_TRACKED_ADDRESSES = 5_000;
export const MAX_REQUESTS_KEPT_PER_ADDRESS = 20;

/** A candidate waits this long, so the admin-address reader has seen the same log lines. */
export const SETTLE_DELAY_MS = 3_000;
export const RESPONSE_TICK_MS = 3_000;
export const MAX_PENDING_CANDIDATES = 500;
/** The same refusal for the same address is written down once per this period. */
export const SKIP_RECORD_REPEAT_MS = 60 * 60_000;

export const BLOCKS_COLLECTION = 'watchdog_blocks';
export const ADMIN_ADDRESSES_COLLECTION = 'watchdog_admin_addresses';
export const RESPONSE_SETTINGS_COLLECTION = 'watchdog_response_settings';
export const RESPONSE_SETTINGS_ID = 'auto-block';
export const BLOCK_LIST_MAX = 200;
export const MAX_REASON_LENGTH = 400;

/** The kind stored on a block an admin asked for by hand (ADR-336). */
export const MANUAL_BLOCK_KIND = 'manual-block';
// invariant(security): a hand block must say why, briefly; the same bounds the route documents.
export const MIN_MANUAL_REASON_LENGTH = 3;
export const MAX_MANUAL_REASON_LENGTH = 200; // invariant(security): the same bound the route documents

/** The one directory the container may write for the host helper. */
export const BLOCK_OUTBOX_DIR = '/block-outbox';
export const BLOCK_REQUEST_FILE = 'requests.json';
/** Written by the host helper into the (read-only) host collector directory. */
export const BLOCKER_STATUS_FILE = 'blocker.json';
export const BLOCKER_STATUS_MAX_BYTES = 256 * 1024;
export const BLOCKER_STALE_AFTER_MS = 60_000;

/** The refreshed copy nginx reads, then the committed baseline. */
export const CRAWLER_RANGE_FILES: readonly string[] = [
  '/crawler-ranges/ranges.conf',
  '/srv/clawai/infra/nginx/verified-crawlers/ranges.conf',
];
export const CRAWLER_RANGE_MAX_BYTES = 4 * 1024 * 1024;

/** Only a 2xx under this prefix proves an admin session: other admin-ish prefixes have public routes. */
export const ADMIN_API_PREFIXES: readonly string[] = ['/api/v1/admin'];

/** The detectors whose request counts as hostile. Every one reads the nginx access log. */
export const HOSTILE_KINDS: readonly string[] = [
  'attack-signature',
  'attack-served',
  'probe-succeeded',
  'success-after-attack',
  'credential-attack-succeeded',
  'login-failure-flood',
  'path-sweep',
  'slow-scan',
  'method-anomaly',
  'large-response-after-attack',
];
/** One confirmed finding of these is enough: each already means a hostile request got something back. */
export const DECISIVE_KINDS: readonly string[] = ['attack-served', 'success-after-attack'];
/** A confirmed finding of these needs several distinct hostile requests behind it. */
export const CORROBORATED_KINDS: readonly string[] = ['attack-signature', 'probe-succeeded'];
export const CREDENTIAL_KIND = 'credential-attack-succeeded';

// invariant(security): findings held per waiting address for the own-work check; more are never ours.
export const MAX_EVENTS_KEPT_PER_CANDIDATE = 200;
