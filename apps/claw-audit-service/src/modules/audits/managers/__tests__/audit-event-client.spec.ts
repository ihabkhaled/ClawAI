import { type Mock, vi } from 'vitest';
import { AuditEventManager } from '../audit-event.manager';

/** One client dimension in audit: usage rows and logins say which app (shared meter M2). */
describe('AuditEventManager and the client', () => {
  let audits: { createAuditLog: Mock };
  let usage: { createUsageEntry: Mock };
  let manager: AuditEventManager;

  beforeEach(() => {
    audits = { createAuditLog: vi.fn().mockResolvedValue({}) };
    usage = { createUsageEntry: vi.fn().mockResolvedValue({}) };
    manager = new AuditEventManager(
      { subscribe: vi.fn() } as never,
      audits as never,
      usage as never,
    );
  });

  // A coding-agent call: usage and no text, the zero-retention shape.
  const agentTurn = {
    timestamp: '2026-11-30T00:00:00.000Z',
    messageId: 'm1',
    threadId: 't1',
    userId: 'u1',
    useMemory: false,
    provider: 'GEMINI',
    model: 'gemini-2.5-flash',
    inputTokens: 100,
    outputTokens: 20,
    latencyMs: 800,
    tokenContext: 'CODING_AGENT',
    clientSurface: 'VSCODE',
  };

  it('records an agent call in the usage ledger with its context and app', async () => {
    await manager.handleMessageCompleted(agentTurn as never);

    expect(usage.createUsageEntry).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'u1',
        action: 'message.completed',
        quantity: 120,
        context: 'CODING_AGENT',
        metadata: expect.objectContaining({ client: 'VSCODE', latencyMs: 800 }),
      }),
    );
  });

  it('leaves the app out when the event names none', async () => {
    await manager.handleMessageCompleted({ ...agentTurn, clientSurface: undefined } as never);

    expect(usage.createUsageEntry.mock.calls[0]?.[0].metadata).not.toHaveProperty('client');
  });

  it('records which app signed in, with the address and agent', async () => {
    await manager.handleUserLogin({
      timestamp: '2026-11-30T00:00:00.000Z',
      userId: 'u1',
      email: 'u@example.com',
      client: 'CLI',
      ipAddress: '203.0.113.7',
      userAgent: 'clawai-cli/1.0',
    } as never);

    expect(audits.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'LOGIN',
        ipAddress: '203.0.113.7',
        details: {
          email: 'u@example.com',
          ipAddress: '203.0.113.7',
          userAgent: 'clawai-cli/1.0',
          client: 'CLI',
        },
      }),
    );
  });
});

describe('AuditEventManager and a sign-out', () => {
  it('records which app signed out, so a CLI bootstrap login and logout read as one', async () => {
    const audits = { createAuditLog: vi.fn().mockResolvedValue({}) };
    const manager = new AuditEventManager(
      { subscribe: vi.fn() } as never,
      audits as never,
      { createUsageEntry: vi.fn() } as never,
    );

    await manager.handleUserLogout({ timestamp: 't', userId: 'u1', client: 'CLI' } as never);

    expect(audits.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'LOGOUT', details: { client: 'CLI' } }),
    );
  });
});
