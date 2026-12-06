import type {
  McpConnectionAttempt,
  McpServerRegistration,
  McpToolInvocation,
} from '../../types.js';

let callIdSeq = 0;

export function makeToolInvocation(overrides: Partial<McpToolInvocation> = {}): McpToolInvocation {
  callIdSeq += 1;
  return {
    kind: 'tool-invocation',
    callId: `call-${callIdSeq}`,
    userId: 'user-1',
    targetKind: 'SERVER',
    targetId: 'server-1',
    toolName: 'read_file',
    riskLevel: 'READ',
    args: { path: 'notes.txt' },
    surface: 'chat',
    occurredAt: new Date('2026-12-05T00:00:00.000Z'),
    ...overrides,
  };
}

export function makeConnectionAttempt(
  overrides: Partial<McpConnectionAttempt> = {},
): McpConnectionAttempt {
  return {
    kind: 'connection-attempt',
    serverId: 'server-1',
    ownerUserId: 'user-1',
    host: 'mcp.example.com',
    origin: 'invoke-handshake',
    outcome: 'ok',
    occurredAt: new Date('2026-12-05T00:00:00.000Z'),
    ...overrides,
  };
}

export function makeServerRegistration(
  overrides: Partial<McpServerRegistration> = {},
): McpServerRegistration {
  return {
    kind: 'server-registered',
    serverId: 'server-1',
    userHash: 'aaaaaaaaaaaaaaaa',
    name: 'Docs search',
    urlHost: 'mcp.example.com',
    transport: 'streamable-http',
    status: 'APPROVED',
    occurredAt: new Date('2026-12-05T00:00:00.000Z'),
    ...overrides,
  };
}
