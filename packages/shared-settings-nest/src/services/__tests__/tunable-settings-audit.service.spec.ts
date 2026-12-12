import { vi } from 'vitest';
import { SettingChangeAction } from '@claw/shared-settings';

import { TunableSettingsAuditService } from '../tunable-settings-audit.service';

function build() {
  const publish = vi.fn();
  return { service: new TunableSettingsAuditService({ publish }), publish };
}

const INPUT = {
  actorUserId: 'admin-1',
  key: 'demo.limit',
  action: SettingChangeAction.Update,
  version: 3,
  reason: 'raise',
  oldValue: '10',
  newValue: '20',
};

describe('TunableSettingsAuditService', () => {
  it('publishes action settings.changed with the actor, key, version, reason and the two numbers', () => {
    const { service, publish } = build();

    service.recordChange(INPUT);

    expect(publish).toHaveBeenCalledWith({
      message: 'Setting demo.limit update to version 3',
      action: 'settings.changed',
      actorUserId: 'admin-1',
      metadata: {
        actorId: 'admin-1',
        key: 'demo.limit',
        change: 'update',
        version: 3,
        reason: 'raise',
        oldValue: '10',
        newValue: '20',
      },
    });
  });

  it('writes a reset the same way, with the removed value as the old one', () => {
    const { service, publish } = build();

    service.recordChange({
      ...INPUT,
      action: SettingChangeAction.Reset,
      oldValue: '20',
      newValue: null,
    });

    expect(publish.mock.calls[0]?.[0].metadata).toMatchObject({
      change: 'reset',
      oldValue: '20',
      newValue: null,
    });
  });

  it('never writes the value of a secret-like key', () => {
    const { service, publish } = build();

    service.recordChange({
      ...INPUT,
      key: 'demo.tokenWindow',
      oldValue: 'old-value-must-not-leak',
      newValue: 'new-value-must-not-leak',
    });

    const line = JSON.stringify(publish.mock.calls[0]?.[0]);
    expect(line).not.toContain('must-not-leak');
    expect(line).toContain('demo.tokenWindow');
    expect(line).toContain('admin-1');
  });
});
