import { Logger } from '@nestjs/common';
import { EventPattern } from '@claw/shared-types';

import { RiskLevel } from '../../../common/enums/risk-level.enum';
import { InvocationAuditManager } from '../../runtime/managers/invocation-audit.manager';
import { builtinTarget, CALL_ID, USER } from '../../runtime/__tests__/runtime-fixtures';
import { ConsentDecision } from '../../../common/enums/consent-decision.enum';
import { InvokeOutcome } from '../../../common/enums/invoke-outcome.enum';
import { type AuditEntry } from '../../runtime/types/invoke.types';
import { PluginEventsManager } from '../managers/plugin-events.manager';

function entry(): AuditEntry {
  return {
    userId: USER,
    target: builtinTarget(),
    callId: CALL_ID,
    surface: 'chat',
    conversationId: 'c-1',
    messageId: 'm-1',
    status: InvokeOutcome.OK,
    consentDecision: ConsentDecision.NOT_REQUIRED,
    tainted: false,
    argsHash: 'a'.repeat(64),
    resultBytes: 12,
    truncated: false,
    errorCode: null,
    durationMs: 8,
  };
}

describe('PluginEventsManager', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('publishes the payload with an event id and a time', async () => {
    const rabbit = { publish: vi.fn().mockResolvedValue(undefined) };

    await new PluginEventsManager(rabbit as never).publish(EventPattern.PLUGIN_INSTALLED, {
      userId: USER,
      installId: 'i-1',
      pluginSlug: 'weather',
      version: '1.0.0',
    });

    expect(rabbit.publish).toHaveBeenCalledWith('plugin.installed', {
      eventId: expect.stringMatching(/^[0-9a-f-]{36}$/),
      occurredAt: expect.stringMatching(/^\d{4}-\d\d-\d\dT/),
      userId: USER,
      installId: 'i-1',
      pluginSlug: 'weather',
      version: '1.0.0',
    });
  });

  it('never fails the request when the bus is down', async () => {
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
    const rabbit = { publish: vi.fn().mockRejectedValue(new Error('channel closed')) };

    await expect(
      new PluginEventsManager(rabbit as never).publish(EventPattern.PLUGIN_UNINSTALLED, {
        userId: USER,
        installId: 'i-1',
        pluginSlug: 'weather',
      }),
    ).resolves.toBeUndefined();
  });

  it('uses the pattern names of the design', () => {
    const names = Object.values(EventPattern).filter((name) => name.startsWith('plugin.'));
    expect(names.sort()).toEqual([
      'plugin.installed',
      'plugin.invoked',
      'plugin.server.needs_review',
      'plugin.server.registered',
      'plugin.uninstalled',
    ]);
  });
});

describe('plugin.invoked', () => {
  it('goes out once per recorded call, with ids and codes only', async () => {
    const repository = { insert: vi.fn().mockResolvedValue(true) };
    const events = { publish: vi.fn().mockResolvedValue(undefined) };

    await new InvocationAuditManager(repository as never, events as never).record(entry());

    expect(events.publish).toHaveBeenCalledWith(EventPattern.PLUGIN_INVOKED, {
      userId: USER,
      callId: CALL_ID,
      installId: builtinTarget().installId,
      serverId: null,
      pluginSlug: 'weather',
      toolName: builtinTarget().toolName,
      surface: 'chat',
      status: 'OK',
      riskLevel: RiskLevel.READ,
      consentDecision: 'NOT_REQUIRED',
      tainted: false,
      errorCode: null,
      durationMs: 8,
    });
    expect(JSON.stringify(events.publish.mock.calls)).not.toContain('a'.repeat(64));
  });

  it('is not repeated for a replayed call id', async () => {
    const repository = { insert: vi.fn().mockResolvedValue(false) };
    const events = { publish: vi.fn() };

    await new InvocationAuditManager(repository as never, events as never).record(entry());

    expect(events.publish).not.toHaveBeenCalled();
  });
});
