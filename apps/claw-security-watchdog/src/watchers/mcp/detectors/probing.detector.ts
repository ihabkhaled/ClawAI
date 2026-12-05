import type { McpWatcherConfig } from '../config.js';
import type {
  McpActivityEvent,
  McpConnectionAttempt,
  McpDetectorFinding,
  McpWatcherState,
} from '../types.js';

/**
 * Flags a burst of failed connection attempts from one source within a sliding window - the shape
 * of someone probing a server (wrong credentials, a port scan behind the URL, a broken or hostile
 * client retrying). The source key is the server id when known, otherwise the owning user id, so a
 * single user hammering several of their own servers also counts as one source.
 */

const FAILURE_OUTCOMES: ReadonlySet<McpConnectionAttempt['outcome']> = new Set([
  'unreachable',
  'rejected',
  'timeout',
  'aborted',
  'oversized',
  'url-blocked',
]);

function sourceKeyOf(event: McpConnectionAttempt): string {
  if (event.serverId !== '') return event.serverId;
  return event.ownerUserId ?? 'unknown';
}

export function detectProbing(
  events: McpActivityEvent[],
  state: McpWatcherState,
  config: Pick<McpWatcherConfig, 'probingFailureThreshold' | 'probingWindowMs'>,
): McpDetectorFinding[] {
  const lastFailureByKey = new Map<string, McpConnectionAttempt>();

  for (const event of events) {
    if (event.kind !== 'connection-attempt' || !FAILURE_OUTCOMES.has(event.outcome)) continue;

    const key = sourceKeyOf(event);
    const now = event.occurredAt.getTime();
    const timestamps = state.failureTimestamps.get(key) ?? [];
    timestamps.push(now);
    const windowStart = now - config.probingWindowMs;
    state.failureTimestamps.set(
      key,
      timestamps.filter((timestamp) => timestamp >= windowStart),
    );
    lastFailureByKey.set(key, event);
  }

  const findings: McpDetectorFinding[] = [];
  for (const [key, event] of lastFailureByKey) {
    const recentCount = state.failureTimestamps.get(key)?.length ?? 0;
    if (recentCount < config.probingFailureThreshold) continue;

    findings.push({
      severity:
        recentCount >= config.probingFailureThreshold * 2 ? 'confirmed-threat' : 'suspicious',
      kind: 'connection-probing',
      source: key,
      summary: `${recentCount} failed MCP connection attempts from '${key}' within ${config.probingWindowMs}ms`,
      evidence: {
        serverId: event.serverId,
        ownerUserId: event.ownerUserId,
        host: event.host,
        failureCount: recentCount,
        windowMs: config.probingWindowMs,
        threshold: config.probingFailureThreshold,
        lastOutcome: event.outcome,
      },
    });
  }

  return findings;
}
