/**
 * The closed whitelist of auto-action types.
 *
 * This is deliberately NOT an extensible registry and NOT a generic
 * "run arbitrary remediation" mechanism. Adding a new action type means
 * editing this file by hand, adding a matching catalog entry (including its
 * undo), a matching method on {@link AutoActionBackend}, and new tests — the
 * friction is intentional. An attacker who can get a crafted event into the
 * pipeline must never be able to make the executor do anything beyond what
 * is enumerated here.
 *
 * Every action is:
 *  - scoped to exactly one target (one source IP, or one API key),
 *  - reversible, and
 *  - automatically undone after a bounded time window — nothing here is
 *    ever a permanent, irreversible action.
 */
export enum AutoActionType {
  /** Temporarily rate-limit a single source IP via fail2ban. */
  RateLimitSourceIp = 'rate-limit-source-ip',
  /** Temporarily disable one specific suspicious API key. */
  DisableApiKey = 'disable-api-key',
}

/** What kind of value `proposedAction.target` must be for a given action type. */
export type AutoActionTargetKind = 'source-ip' | 'api-key-id';

export interface AutoActionCatalogEntry {
  readonly type: AutoActionType;
  readonly targetKind: AutoActionTargetKind;
  /** Human-readable description of exactly what the action does, for audit logs. */
  readonly description: string;
  /** Human-readable description of the automatic undo, for audit logs. */
  readonly undoDescription: string;
  /** Bounded time window, in ms, after which the undo automatically fires. */
  readonly undoAfterMs: number;
}

/**
 * The whitelist. `Object.freeze` plus `as const`-style readonly fields so a
 * stray assignment elsewhere in the codebase can't silently widen it.
 */
export const AUTO_ACTION_CATALOG: Readonly<Record<AutoActionType, AutoActionCatalogEntry>> =
  Object.freeze({
    [AutoActionType.RateLimitSourceIp]: Object.freeze({
      type: AutoActionType.RateLimitSourceIp,
      targetKind: 'source-ip',
      description: 'Temporarily rate-limit this specific source IP for 15 minutes via fail2ban.',
      undoDescription:
        'Remove the fail2ban jail entry for the source IP, restoring normal rate limits.',
      undoAfterMs: 15 * 60_000,
    }),
    [AutoActionType.DisableApiKey]: Object.freeze({
      type: AutoActionType.DisableApiKey,
      targetKind: 'api-key-id',
      description: 'Temporarily disable one specific suspicious API key.',
      undoDescription: 'Re-enable the API key.',
      undoAfterMs: 30 * 60_000,
    }),
  });

/** Type guard: is `value` a member of the closed {@link AutoActionType} enum? */
export function isKnownAutoActionType(value: unknown): value is AutoActionType {
  return (
    typeof value === 'string' && Object.prototype.hasOwnProperty.call(AUTO_ACTION_CATALOG, value)
  );
}

/** Looks up the catalog entry for a type, or `undefined` for anything not whitelisted. */
export function getAutoActionCatalogEntry(type: unknown): AutoActionCatalogEntry | undefined {
  // `type` is narrowed by `isKnownAutoActionType` above to the closed `AutoActionType` enum —
  // every member of which has a catalog entry — never an arbitrary request-derived string.
  // eslint-disable-next-line security/detect-object-injection
  return isKnownAutoActionType(type) ? AUTO_ACTION_CATALOG[type] : undefined;
}

// Four unrolled octets rather than `(\d{1,3}\.){3}\d{1,3}`: a group repeated via `{3}` that
// itself contains a repeated `\d{1,3}` is a nested-repetition ("star height 2") shape that is
// a real catastrophic-backtracking risk in general, so it is avoided here on principle even
// though these particular bounds are small.
const IPV4_PATTERN = /^\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}$/;

/**
 * Loose IPv6-ish shape check: every character is hex or `:`, and at least one `:` is present.
 * Deliberately a manual scan, not a regex — see `isPlausibleTarget`'s doc comment, this is only
 * ever a shape check, not a full validator — so there is no backtracking risk no matter how the
 * target is shaped.
 */
function looksLikeIpv6(value: string): boolean {
  let sawColon = false;
  for (const char of value) {
    if (char === ':') {
      sawColon = true;
      continue;
    }
    const isHexDigit =
      (char >= '0' && char <= '9') || (char >= 'a' && char <= 'f') || (char >= 'A' && char <= 'F');
    if (!isHexDigit) return false;
  }
  return sawColon;
}

/**
 * Validates that `target` is a plausible value for `targetKind`. This is a
 * shape check, not a full IP/key-format validator — its job is to reject
 * obviously-wrong or empty targets before they ever reach the action
 * backend, not to replace backend-side validation.
 */
export function isPlausibleTarget(
  targetKind: AutoActionTargetKind,
  target: unknown,
): target is string {
  if (typeof target !== 'string' || target.trim().length === 0) return false;
  if (targetKind === 'source-ip') {
    const trimmed = target.trim();
    return IPV4_PATTERN.test(trimmed) || looksLikeIpv6(trimmed);
  }
  // 'api-key-id': no fixed format is mandated service-wide, just "non-empty,
  // no whitespace, reasonably short" to keep it from being some other kind
  // of payload (a path, a script, a huge blob) smuggled in as a "key id".
  return /^[A-Za-z0-9_-]{1,128}$/.test(target.trim());
}
