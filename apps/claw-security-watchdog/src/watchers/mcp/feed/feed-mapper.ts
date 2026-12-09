import type {
  McpActivityEvent,
  McpInvocationOutcome,
  McpServerRegistration,
  McpToolInvocation,
} from '../types.js';

/** What plugin-service `GET /internal/plugins/activity-feed` answers. See docs/08-runtime-devops/watchdog-mcp-feed.md. */
export interface McpFeedPage {
  invocations: unknown[];
  servers: unknown[];
  invocationsCursor: string | null;
  serversCursor: string | null;
}

const OUTCOMES: ReadonlySet<string> = new Set<McpInvocationOutcome>([
  'OK',
  'ERROR',
  'TIMEOUT',
  'DENIED',
  'CONSENT_DECLINED',
  'CONSENT_TIMEOUT',
  'RATE_LIMITED',
  'QUOTA_EXCEEDED',
  'BLOCKED',
]);
const RISKS: ReadonlySet<string> = new Set(['READ', 'WRITE', 'DESTRUCTIVE']);
const TEXT_MAX = 200;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function text(value: unknown): string | null {
  return typeof value === 'string' && value !== '' ? value.slice(0, TEXT_MAX) : null;
}

function optionalText(value: unknown): string | null {
  return text(value);
}

function time(value: unknown): Date | null {
  if (typeof value !== 'string') return null;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function cursor(value: unknown): string | null {
  return typeof value === 'string' && value.length <= 100 ? value : null;
}

/** Validates the envelope. Rows are validated one by one later, so a bad row never drops a page. */
export function parseFeedPage(payload: unknown): McpFeedPage | null {
  if (!isRecord(payload)) return null;
  const { invocations, servers } = payload;
  if (!Array.isArray(invocations) || !Array.isArray(servers)) return null;
  return {
    invocations,
    servers,
    invocationsCursor: cursor(payload['invocationsCursor']),
    serversCursor: cursor(payload['serversCursor']),
  };
}

export function mapInvocation(row: unknown): McpToolInvocation | null {
  if (!isRecord(row)) return null;
  const id = text(row['id']);
  const toolName = text(row['toolName']);
  const userHash = text(row['userHash']);
  const occurredAt = time(row['at']);
  const outcome = text(row['outcome']);
  const risk = text(row['riskLevel']);
  if (id === null || toolName === null || userHash === null || occurredAt === null) return null;
  if (outcome === null || !OUTCOMES.has(outcome)) return null;
  const serverId = text(row['serverId']);
  const duration = row['durationMs'];
  return {
    kind: 'tool-invocation',
    callId: id,
    userId: userHash,
    userHash,
    targetKind: serverId === null ? 'CATALOG' : 'SERVER',
    targetId: serverId ?? 'catalog',
    toolName,
    riskLevel:
      risk !== null && RISKS.has(risk) ? (risk as McpToolInvocation['riskLevel']) : 'WRITE',
    args: {},
    surface: 'feed',
    occurredAt,
    outcome: outcome as McpInvocationOutcome,
    errorCode: optionalText(row['errorCode']),
    durationMs: typeof duration === 'number' && Number.isFinite(duration) ? duration : null,
    serverName: optionalText(row['serverName']),
    urlHost: optionalText(row['urlHost']),
  };
}

export function mapServer(row: unknown): McpServerRegistration | null {
  if (!isRecord(row)) return null;
  const serverId = text(row['id']);
  const userHash = text(row['userHash']);
  const urlHost = text(row['urlHost']);
  const occurredAt = time(row['at']);
  if (serverId === null || userHash === null || urlHost === null || occurredAt === null)
    return null;
  return {
    kind: 'server-registered',
    serverId,
    userHash,
    name: text(row['name']) ?? '',
    urlHost,
    transport: text(row['transport']) ?? 'unknown',
    status: text(row['status']) ?? 'unknown',
    occurredAt,
  };
}

/** Maps a whole page; rows that fail validation are counted and dropped, never thrown on. */
export function mapFeedPage(page: McpFeedPage): { events: McpActivityEvent[]; dropped: number } {
  const events: McpActivityEvent[] = [];
  let dropped = 0;
  for (const row of page.invocations) {
    const mapped = mapInvocation(row);
    if (mapped === null) dropped += 1;
    else events.push(mapped);
  }
  for (const row of page.servers) {
    const mapped = mapServer(row);
    if (mapped === null) dropped += 1;
    else events.push(mapped);
  }
  events.sort((a, b) => a.occurredAt.getTime() - b.occurredAt.getTime());
  return { events, dropped };
}
