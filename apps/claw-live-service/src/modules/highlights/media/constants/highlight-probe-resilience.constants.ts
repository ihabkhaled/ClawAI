import { HighlightErrorCode } from '@claw/shared-types';

// Patient retry and short caches for the link check (probe). Everything here is a way to ASK LESS
// OFTEN or WAIT LONGER between asks; nothing raises a request rate, sends a cookie or gets around a
// bot check (owner decision 2026-12-02, ADR-237 note).

/** Waits before the first and the second retry: at most two retries, never faster than this. */
export const HIGHLIGHT_PROBE_RETRY_WAITS_MS: readonly number[] = [4000, 12_000];
/** Each wait is its base value times a random factor in 1 +/- this share, so replicas do not line up. */
export const HIGHLIGHT_PROBE_RETRY_JITTER = 0.25;
/**
 * All attempts and waits of one probe together. The gateway's read timeout is 60 s (nginx default for
 * the Highlight location), so a person is never left waiting past it.
 */
export const HIGHLIGHT_PROBE_TOTAL_BUDGET_MS = 55_000;
/** A retry starts only when its wait plus this much attempt time still fits in the budget. */
export const HIGHLIGHT_PROBE_RETRY_MIN_ATTEMPT_MS = 10_000;

/** A failed probe is remembered this long, for every user (the block is per address and moment). */
export const HIGHLIGHT_PROBE_FAILURE_CACHE_SECONDS = 120;
/** A successful probe's facts are remembered this long. The token is still signed per user. */
export const HIGHLIGHT_PROBE_FACTS_CACHE_SECONDS = 600;
/** The key holds the hashed canonical video id (`sourceIdentity`), never a link or a raw id. */
export const HIGHLIGHT_PROBE_CACHE_KEY_PREFIX = 'claw:highlight:probe-cache:';
/** `sourceIdentity` is a SHA-256 hex digest; anything else is not used as a key. */
export const HIGHLIGHT_PROBE_CACHE_IDENTITY_PATTERN = /^[0-9a-f]{64}$/u;
/** One cache read or write may take this long; a slower Redis counts as a miss, never as a failure. */
export const HIGHLIGHT_PROBE_CACHE_TIMEOUT_MS = 500;

/**
 * Failures that are a fact about the source or the server's address for a moment, not about the
 * caller (plan length, capacity or a cancelled request): safe to show to the next person too.
 */
export const HIGHLIGHT_PROBE_CACHEABLE_FAILURES: ReadonlySet<HighlightErrorCode> = new Set([
  HighlightErrorCode.HIGHLIGHT_SOURCE_SERVER_BLOCKED,
  HighlightErrorCode.HIGHLIGHT_SOURCE_TIMEOUT,
  HighlightErrorCode.HIGHLIGHT_SOURCE_RATE_LIMITED,
  HighlightErrorCode.HIGHLIGHT_SOURCE_FAILED,
  HighlightErrorCode.HIGHLIGHT_SOURCE_NOT_FOUND,
  HighlightErrorCode.HIGHLIGHT_SOURCE_LOGIN_REQUIRED,
  HighlightErrorCode.HIGHLIGHT_SOURCE_GEO_BLOCKED,
]);
