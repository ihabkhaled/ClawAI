import type { McpWatcherConfig } from '../config.js';
import type { McpActivityEvent, McpDetectorFinding, McpWatcherState } from '../types.js';

/**
 * Flags a `connection-attempt` from a host that is unexpected for that server: either the host
 * points at a private/internal/metadata address (the same shape plugin-service's egress guard
 * refuses, see `modules/egress/constants/egress.constants.ts` and `internal-egress-refusal.utility.ts`),
 * or the server has previously connected from a different host than this one (host drift - DNS
 * rebinding, a hijacked registration, or a stale/forged record).
 */

// Every octet group unrolled explicitly (`\d{1,3}\.\d{1,3}\.\d{1,3}` etc.) rather than
// `(\.\d{1,3}){3}`: a group repeated via `{3}`/`{2}` that itself contains a repeated `\d{1,3}`
// is a nested-repetition ("star height 2") shape that is a real catastrophic-backtracking risk
// in general, so it is avoided here on principle even though these particular bounds are small.
const PRIVATE_OR_INTERNAL_HOST_RE =
  /^(localhost|127\.\d{1,3}\.\d{1,3}\.\d{1,3}|0\.0\.0\.0|10\.\d{1,3}\.\d{1,3}\.\d{1,3}|172\.(1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|169\.254\.\d{1,3}\.\d{1,3}|::1|f[cd][0-9a-f]{2}:)/i;

const METADATA_HOST_RE = /^(metadata\.google\.internal|metadata\.azure\.com|100\.100\.100\.200)$/i;

function isBuiltinUnexpectedHost(host: string): boolean {
  const normalized = host.trim().toLowerCase();
  return PRIVATE_OR_INTERNAL_HOST_RE.test(normalized) || METADATA_HOST_RE.test(normalized);
}

type BlockReason = 'egress-guard-refused' | 'configured-blocklist' | 'private-or-metadata-range';

function reasonFor(outcomeIsBlocked: boolean, matchedExtra: boolean): BlockReason {
  if (outcomeIsBlocked) return 'egress-guard-refused';
  if (matchedExtra) return 'configured-blocklist';
  return 'private-or-metadata-range';
}

export function detectUnexpectedSource(
  events: McpActivityEvent[],
  state: McpWatcherState,
  config: Pick<McpWatcherConfig, 'extraBlockedHostSubstrings'>,
): McpDetectorFinding[] {
  const findings: McpDetectorFinding[] = [];

  for (const event of events) {
    if (event.kind !== 'connection-attempt') continue;
    const host = event.host.trim().toLowerCase();

    const matchedExtra = config.extraBlockedHostSubstrings.find((substring) =>
      host.includes(substring.toLowerCase()),
    );
    if (
      isBuiltinUnexpectedHost(host) ||
      matchedExtra !== undefined ||
      event.outcome === 'url-blocked'
    ) {
      findings.push({
        severity: 'confirmed-threat',
        kind: 'unexpected-connection-source',
        source: event.serverId,
        summary: `MCP connection attempt to internal/blocked host '${event.host}'`,
        evidence: {
          serverId: event.serverId,
          ownerUserId: event.ownerUserId,
          host: event.host,
          origin: event.origin,
          outcome: event.outcome,
          reason: reasonFor(event.outcome === 'url-blocked', matchedExtra !== undefined),
        },
      });
      // Still record the host below so a later, non-blocked attempt is compared against it too.
    }

    const previousHost = state.lastHostByServer.get(event.serverId);
    if (previousHost !== undefined && previousHost !== host && event.outcome === 'ok') {
      findings.push({
        severity: 'suspicious',
        kind: 'unexpected-connection-source',
        source: event.serverId,
        summary: `MCP server ${event.serverId} connected from a new host ('${event.host}'), previously '${previousHost}'`,
        evidence: {
          serverId: event.serverId,
          ownerUserId: event.ownerUserId,
          previousHost,
          host: event.host,
          origin: event.origin,
        },
      });
    }
    if (event.outcome === 'ok') {
      state.lastHostByServer.set(event.serverId, host);
    }
  }

  return findings;
}
