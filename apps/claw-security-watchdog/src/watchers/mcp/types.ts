/**
 * Shapes for the MCP activity watcher.
 *
 * `McpActivityEvent` is the contract this watcher consumes. It mirrors the real MCP surface built
 * in `apps/claw-plugin-service` (`modules/mcp-servers`, `modules/runtime`):
 *   - a connection attempt is the discovery handshake plugin-service runs before storing a user's
 *     own server (`McpServersService.register`/`refresh`), a curated-catalog health probe, or the
 *     handshake `McpClientManager` redoes before a tool call;
 *   - a tool invocation is one `POST /plugins/invoke` call, shaped like `InvokeBody`
 *     (`modules/runtime/dto/invoke.dto.ts`) plus the resolved risk level of the tool that was called.
 *
 * See `source.ts` for why nothing in this codebase produces these events yet.
 */

/** How an MCP connection attempt ended, mirroring `McpFailureKind` plus the egress guard's own refusal and a clean result. */
export type McpConnectionOutcome =
  'ok' | 'unreachable' | 'rejected' | 'timeout' | 'aborted' | 'oversized' | 'url-blocked';

/** Where the attempt was triggered from, mirroring the real call sites in plugin-service. */
export type McpConnectionOrigin =
  'user-register' | 'user-refresh' | 'invoke-handshake' | 'curated-probe' | 'health-check';

/** One attempt to reach an MCP server (handshake + optional tools/list), successful or not. */
export interface McpConnectionAttempt {
  kind: 'connection-attempt';
  serverId: string;
  ownerUserId: string | null;
  /** The host actually dialled (after DNS), e.g. the stored `urlHost` on the server record. */
  host: string;
  origin: McpConnectionOrigin;
  outcome: McpConnectionOutcome;
  occurredAt: Date;
}

/** One `tools/call` made through the invoke path, mirroring `InvokeBody` + the tool's resolved risk. */
export interface McpToolInvocation {
  kind: 'tool-invocation';
  callId: string;
  userId: string;
  targetKind: 'CATALOG' | 'SERVER';
  targetId: string;
  toolName: string;
  riskLevel: 'READ' | 'WRITE' | 'DESTRUCTIVE';
  args: Record<string, unknown>;
  surface: string;
  occurredAt: Date;
}

export type McpActivityEvent = McpConnectionAttempt | McpToolInvocation;

/** A single finding a detector produced for one or more activity events. */
export interface McpDetectorFinding {
  /** 'suspicious' for one signal, 'confirmed-threat' only for a clearer multi-signal or known-bad match. */
  severity: 'suspicious' | 'confirmed-threat';
  kind: 'suspicious-tool-argument' | 'unexpected-connection-source' | 'connection-probing';
  /** Source identity the finding is about: a server id, a user id, or a host. */
  source: string;
  summary: string;
  evidence: unknown;
}

/** Mutable, cross-poll memory the detectors need. Owned by the watcher, created once per `start()`. */
export interface McpWatcherState {
  /** Last host seen for a given server id, to catch a server's traffic suddenly dialling somewhere else. */
  lastHostByServer: Map<string, string>;
  /** Recent failed-connection timestamps per source (serverId, falling back to ownerUserId), for probing detection. */
  failureTimestamps: Map<string, number[]>;
}

export function createMcpWatcherState(): McpWatcherState {
  return { lastHostByServer: new Map(), failureTimestamps: new Map() };
}
