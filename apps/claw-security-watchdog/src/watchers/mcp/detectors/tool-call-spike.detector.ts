import type { McpWatcherConfig } from '../config.js';
import type { McpActivityEvent, McpDetectorFinding, McpWatcherState } from '../types.js';
import { recordAndCheck } from './rate-window.js';

/** Keys a call is counted under: its server (or catalog target) and its user digest. */
export function callKeysOf(event: McpActivityEvent): string[] {
  if (event.kind !== 'tool-invocation') return [];
  const keys = [`server:${event.targetId}`];
  if (event.userHash !== undefined) keys.push(`user:${event.userHash}`);
  return keys;
}

/**
 * Flags more than `spikeThreshold` tool calls from one server, or from one user, inside the
 * window. Counts every call whatever its outcome: a hammered server is worth a look even when
 * every call succeeds. Always 'suspicious': volume alone is never proof.
 */
export function detectToolCallSpike(
  events: McpActivityEvent[],
  state: McpWatcherState,
  config: Pick<McpWatcherConfig, 'spikeThreshold' | 'spikeWindowMs'>,
): McpDetectorFinding[] {
  const findings: McpDetectorFinding[] = [];
  for (const event of events) {
    if (event.kind !== 'tool-invocation') continue;
    const hits = recordAndCheck(
      state.callTimestamps,
      state.lastFlaggedAt,
      'spike',
      callKeysOf(event),
      event.occurredAt.getTime(),
      config.spikeThreshold,
      config.spikeWindowMs,
    );
    for (const hit of hits) {
      findings.push({
        severity: 'suspicious',
        kind: 'tool-call-spike',
        source: hit.key,
        summary: `${hit.count} MCP tool calls from '${hit.key}' within ${config.spikeWindowMs}ms`,
        evidence: {
          key: hit.key,
          callCount: hit.count,
          windowMs: config.spikeWindowMs,
          threshold: config.spikeThreshold,
          lastTool: event.toolName,
          serverName: event.serverName ?? null,
          urlHost: event.urlHost ?? null,
        },
      });
    }
  }
  return findings;
}
