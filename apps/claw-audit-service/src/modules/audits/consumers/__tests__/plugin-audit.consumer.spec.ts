import { Logger } from '@nestjs/common';
import { EventPattern } from '@claw/shared-types';

import { PluginAuditConsumer } from '../plugin-audit.consumer';

async function build() {
  const handlers = new Map<string, (raw: unknown) => Promise<void>>();
  const rabbit = {
    subscribe: vi.fn().mockImplementation(async (pattern: string, handler) => {
      handlers.set(pattern, handler);
    }),
  };
  const audits = { createAuditLog: vi.fn().mockResolvedValue(undefined) };
  await new PluginAuditConsumer(rabbit as never, audits as never).onModuleInit();
  const deliver = async (pattern: string, raw: unknown): Promise<void> => {
    await handlers.get(pattern)?.(raw);
  };
  return { handlers, audits, deliver };
}

const base = { eventId: 'e-1', occurredAt: '2026-12-11T10:00:00.000Z', userId: 'user-1' };

const invoked = {
  ...base,
  callId: 'chat-1',
  installId: 'install-1',
  serverId: null,
  pluginSlug: 'weather',
  toolName: 'forecast',
  surface: 'chat',
  status: 'OK',
  riskLevel: 'READ',
  consentDecision: 'NOT_REQUIRED',
  tainted: false,
  errorCode: null,
  durationMs: 12,
};

describe('PluginAuditConsumer', () => {
  beforeEach(() => {
    vi.spyOn(Logger.prototype, 'log').mockImplementation(() => {});
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('subscribes to the five plugin events', async () => {
    const { handlers } = await build();

    expect([...handlers.keys()].sort()).toEqual([
      'plugin.installed',
      'plugin.invoked',
      'plugin.server.needs_review',
      'plugin.server.registered',
      'plugin.uninstalled',
    ]);
  });

  it('writes an install against the install id', async () => {
    const { audits, deliver } = await build();

    await deliver(EventPattern.PLUGIN_INSTALLED, {
      ...base,
      installId: 'install-1',
      pluginSlug: 'weather',
      version: '1.0.0',
    });

    expect(audits.createAuditLog).toHaveBeenCalledExactlyOnceWith({
      userId: 'user-1',
      action: 'plugin.installed',
      entityType: 'plugin_install',
      entityId: 'install-1',
      severity: 'LOW',
      details: {
        eventId: 'e-1',
        occurredAt: base.occurredAt,
        pluginSlug: 'weather',
        version: '1.0.0',
      },
    });
  });

  it('writes an uninstall', async () => {
    const { audits, deliver } = await build();

    await deliver(EventPattern.PLUGIN_UNINSTALLED, {
      ...base,
      installId: 'install-1',
      pluginSlug: 'weather',
    });

    expect(audits.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'plugin.uninstalled', entityId: 'install-1' }),
    );
  });

  it('copies only the listed fields, so arguments or a token never reach the store', async () => {
    const { audits, deliver } = await build();

    await deliver(EventPattern.PLUGIN_INVOKED, {
      ...invoked,
      arguments: { city: 'Cairo' },
      result: 'sunny',
      accessToken: 'not-a-real-token',
    });

    const row = audits.createAuditLog.mock.calls[0]?.[0] as { details: Record<string, unknown> };
    expect(Object.keys(row.details).sort()).toEqual([
      'callId',
      'consentDecision',
      'durationMs',
      'errorCode',
      'eventId',
      'occurredAt',
      'pluginSlug',
      'riskLevel',
      'status',
      'surface',
      'tainted',
      'toolName',
    ]);
    expect(row).toMatchObject({
      entityType: 'plugin_install',
      entityId: 'install-1',
      severity: 'LOW',
    });
  });

  it('files a call on an own server under the server, and marks a failed call', async () => {
    const { audits, deliver } = await build();

    await deliver(EventPattern.PLUGIN_INVOKED, {
      ...invoked,
      installId: null,
      serverId: 'server-1',
      status: 'DENIED',
    });

    expect(audits.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        entityType: 'mcp_server',
        entityId: 'server-1',
        severity: 'MEDIUM',
      }),
    );
  });

  it.each([
    [EventPattern.PLUGIN_SERVER_REGISTERED, 'LOW'],
    [EventPattern.PLUGIN_SERVER_NEEDS_REVIEW, 'MEDIUM'],
  ])('writes %s against the server', async (pattern, severity) => {
    const { audits, deliver } = await build();

    await deliver(pattern, { ...base, serverId: 'server-1', urlHost: 'mcp.example.com' });

    expect(audits.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        action: pattern,
        entityType: 'mcp_server',
        entityId: 'server-1',
        severity,
      }),
    );
  });

  it('cuts a long value and drops a nested one', async () => {
    const { audits, deliver } = await build();

    await deliver(EventPattern.PLUGIN_INSTALLED, {
      ...base,
      installId: 'install-1',
      pluginSlug: 'x'.repeat(5000),
      version: { nested: 'object' },
    });

    const row = audits.createAuditLog.mock.calls[0]?.[0] as { details: Record<string, unknown> };
    expect(row.details['pluginSlug']).toHaveLength(256);
    expect(row.details['version']).toBeNull();
  });

  it.each([null, 'text', {}, { userId: 'u' }, { installId: 'i' }, { userId: 7, installId: 'i' }])(
    'ignores a malformed event %j',
    async (raw) => {
      const { audits, deliver } = await build();

      await deliver(EventPattern.PLUGIN_INSTALLED, raw);

      expect(audits.createAuditLog).not.toHaveBeenCalled();
    },
  );

  it('rethrows a failed write, so the broker retries and keeps the event', async () => {
    const { audits, deliver } = await build();
    audits.createAuditLog.mockRejectedValue(new Error('db down'));

    await expect(
      deliver(EventPattern.PLUGIN_INSTALLED, { ...base, installId: 'install-1' }),
    ).rejects.toThrow('db down');
  });
});
