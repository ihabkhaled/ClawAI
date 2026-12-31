import { DomainPolicyOutcome } from '../enums/domain-policy-outcome.enum';
import type { DomainPolicyResult } from '../types/domain-policy.types';
import { adminBlockedPatterns } from './reading-block-registry.utility';

/**
 * Evaluates a URL against per-provider (or global) allowlist/blocklist
 * rules. Pure function — no I/O. Called from both the fetch pipeline
 * (pre-adapter) and the search pipeline (when dropping untrusted
 * results from a provider's response).
 *
 * Rules:
 *   - Empty allowlist AND empty blocklist → ALLOWED
 *   - Host on blocklist (exact or wildcard), or on the admin block list → BLOCKED (wins over allow)
 *   - Allowlist non-empty AND host not on it → NOT_ALLOWED
 *   - Host on allowlist (exact or wildcard)  → ALLOWED
 *   - Invalid URL                            → INVALID_URL
 *
 * Matching:
 *   - Case-insensitive
 *   - Entries without `*.` prefix: exact match only
 *     (so "github.com" does NOT match "api.github.com")
 *   - Entries starting with `*.`: suffix match
 *     ("*.github.com" matches "api.github.com" but NOT "github.com")
 */
export function evaluateDomainPolicy(
  rawUrl: string,
  allowlist: readonly string[],
  blocklist: readonly string[],
): DomainPolicyResult {
  let host: string;
  try {
    const parsed = new URL(rawUrl);
    host = withoutRootDot(parsed.hostname.toLowerCase());
  } catch {
    return { outcome: DomainPolicyOutcome.INVALID_URL, reason: `Invalid URL: ${rawUrl}` };
  }

  // The admin block list (removal requests) applies to every caller, whatever blocklist it passed.
  const onBlocklist =
    blocklist.some((pattern) => matchesPattern(host, pattern)) ||
    adminBlockedPatterns().some((pattern) => matchesPattern(host, pattern));
  if (onBlocklist) {
    return {
      outcome: DomainPolicyOutcome.BLOCKED,
      reason: `Host ${host} matches the provider blocklist`,
      host,
    };
  }

  if (allowlist.length === 0) {
    return { outcome: DomainPolicyOutcome.ALLOWED, host };
  }

  const onAllowlist = allowlist.some((pattern) => matchesPattern(host, pattern));
  if (onAllowlist) {
    return { outcome: DomainPolicyOutcome.ALLOWED, host };
  }

  return {
    outcome: DomainPolicyOutcome.NOT_ALLOWED,
    reason: `Host ${host} is not on the provider allowlist`,
    host,
  };
}

function matchesPattern(host: string, pattern: string): boolean {
  const normalized = withoutRootDot(pattern.trim().toLowerCase());
  if (normalized.length === 0) {
    return false;
  }
  if (normalized.startsWith('*.')) {
    const suffix = normalized.slice(1);
    return host.endsWith(suffix) && host.length > suffix.length;
  }
  return host === normalized;
}

/** `example.com.` names the same host as `example.com`. */
function withoutRootDot(host: string): string {
  let end = host.length;
  while (end > 0 && host.charAt(end - 1) === '.') {
    end -= 1;
  }
  return host.slice(0, end);
}
