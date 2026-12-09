import type { McpWatcherConfig } from '../config.js';
import type {
  McpActivityEvent,
  McpDetectorFinding,
  McpServerRegistration,
  McpWatcherState,
} from '../types.js';
import { classifyMcpHost, isInternalHostClass, type McpHostClass } from './host-class.js';
import { recordAndCheck } from './rate-window.js';

const SHELL_IN_TEXT_RE = /[;|&$`<>\\]|\$\(/;

function suspicionOf(
  event: McpServerRegistration,
  hostClass: McpHostClass,
): { severity: 'suspicious' | 'confirmed-threat'; reason: string } | null {
  if (isInternalHostClass(hostClass)) {
    // The egress guard refuses these at registration; a stored one means the guard was bypassed.
    return { severity: 'confirmed-threat', reason: `host-${hostClass}` };
  }
  if (hostClass === 'shell-metacharacters')
    return { severity: 'suspicious', reason: 'host-shell-metacharacters' };
  if (hostClass === 'raw-ip') return { severity: 'suspicious', reason: 'host-raw-ip' };
  if (SHELL_IN_TEXT_RE.test(event.name))
    return { severity: 'suspicious', reason: 'name-shell-metacharacters' };
  return null;
}

/**
 * Every new user MCP server is recorded as an `info` event (so the dashboard shows registrations),
 * and escalated when its host is internal or a raw IP, when the host or name carries shell
 * metacharacters, or when one user registers a burst of servers.
 */
export function detectServerRegistration(
  events: McpActivityEvent[],
  state: McpWatcherState,
  config: Pick<McpWatcherConfig, 'registrationBurstThreshold' | 'registrationWindowMs'>,
): McpDetectorFinding[] {
  const findings: McpDetectorFinding[] = [];
  for (const event of events) {
    if (event.kind !== 'server-registered') continue;
    const hostClass = classifyMcpHost(event.urlHost);
    const base = {
      serverId: event.serverId,
      userHash: event.userHash,
      name: event.name,
      urlHost: event.urlHost,
      transport: event.transport,
      status: event.status,
      hostClass,
    };

    findings.push({
      severity: 'info',
      kind: 'mcp-server-registered',
      source: event.serverId,
      summary: `MCP server '${event.name}' registered (host ${event.urlHost})`,
      evidence: base,
    });

    const suspicion = suspicionOf(event, hostClass);
    if (suspicion !== null) {
      findings.push({
        severity: suspicion.severity,
        kind: 'suspicious-mcp-server',
        source: event.serverId,
        summary: `Suspicious MCP server registered: ${suspicion.reason} (host ${event.urlHost})`,
        evidence: { ...base, reason: suspicion.reason },
      });
    }

    for (const hit of recordAndCheck(
      state.registrationTimestamps,
      state.lastFlaggedAt,
      'registration',
      [event.userHash],
      event.occurredAt.getTime(),
      config.registrationBurstThreshold,
      config.registrationWindowMs,
    )) {
      findings.push({
        severity: 'suspicious',
        kind: 'suspicious-mcp-server',
        source: `user:${hit.key}`,
        summary: `${hit.count} MCP servers registered by one user within ${config.registrationWindowMs}ms`,
        evidence: { userHash: hit.key, registrations: hit.count, reason: 'registration-burst' },
      });
    }
  }
  return findings;
}
