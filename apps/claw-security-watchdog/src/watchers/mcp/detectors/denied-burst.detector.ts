import type { McpWatcherConfig } from '../config.js';
import type {
  McpActivityEvent,
  McpDetectorFinding,
  McpInvocationOutcome,
  McpWatcherState,
} from '../types.js';
import { callKeysOf } from './tool-call-spike.detector.js';
import { recordAndCheck } from './rate-window.js';

const FAILED_OUTCOMES: ReadonlySet<McpInvocationOutcome> = new Set([
  'ERROR',
  'TIMEOUT',
  'DENIED',
  'CONSENT_DECLINED',
  'CONSENT_TIMEOUT',
  'RATE_LIMITED',
  'QUOTA_EXCEEDED',
  'BLOCKED',
]);

/** The tool was started, or may have been. Every other failed outcome refused the call before it ran. */
const MAY_HAVE_RUN: ReadonlySet<McpInvocationOutcome> = new Set(['ERROR', 'TIMEOUT']);

/**
 * Flags a burst of denied, blocked or failed tool calls from one server or user: someone feeling
 * for what the consent gate, the plan gate or the egress guard will let through. A BLOCKED call
 * (the egress guard or an admin block refused it) in the burst raises it to 'confirmed-threat'.
 * The finding says `refused` only when no ERROR or TIMEOUT call is inside the window.
 */
export function detectDeniedBurst(
  events: McpActivityEvent[],
  state: McpWatcherState,
  config: Pick<McpWatcherConfig, 'deniedBurstThreshold' | 'deniedBurstWindowMs'>,
): McpDetectorFinding[] {
  const findings: McpDetectorFinding[] = [];
  for (const event of events) {
    if (event.kind !== 'tool-invocation') continue;
    if (event.outcome === undefined || !FAILED_OUTCOMES.has(event.outcome)) continue;
    const at = event.occurredAt.getTime();
    if (MAY_HAVE_RUN.has(event.outcome)) {
      for (const key of callKeysOf(event)) state.lastMayHaveRunAt.set(key, at);
    }
    const hits = recordAndCheck(
      state.deniedTimestamps,
      state.lastFlaggedAt,
      'denied',
      callKeysOf(event),
      at,
      config.deniedBurstThreshold,
      config.deniedBurstWindowMs,
    );
    for (const hit of hits) {
      const ranAt = state.lastMayHaveRunAt.get(hit.key);
      const allRefused = ranAt === undefined || ranAt < at - config.deniedBurstWindowMs;
      findings.push({
        ...(allRefused ? { outcome: 'refused' as const } : {}),
        severity: event.outcome === 'BLOCKED' ? 'confirmed-threat' : 'suspicious',
        kind: 'denied-call-burst',
        source: hit.key,
        summary: `${hit.count} denied or failed MCP tool calls from '${hit.key}' within ${config.deniedBurstWindowMs}ms`,
        evidence: {
          key: hit.key,
          failedCount: hit.count,
          windowMs: config.deniedBurstWindowMs,
          threshold: config.deniedBurstThreshold,
          lastOutcome: event.outcome,
          lastErrorCode: event.errorCode ?? null,
          lastTool: event.toolName,
          urlHost: event.urlHost ?? null,
        },
      });
    }
  }
  return findings;
}
