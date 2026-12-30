import { vi } from 'vitest';
import { SettingChangeAction } from '@claw/shared-settings';

import { isSecretLikeSettingKey } from '../../utilities/tunable-setting-key.utility';
import { TunableSettingsAuditService } from '../tunable-settings-audit.service';

function build() {
  const publish = vi.fn().mockResolvedValue(undefined);
  const service = new TunableSettingsAuditService({ publish } as never);
  return { service, publish };
}

function lastPayload(publish: ReturnType<typeof vi.fn>): Record<string, unknown> {
  return JSON.parse(JSON.stringify(publish.mock.calls.at(-1)?.[1])) as Record<string, unknown>;
}

describe('TunableSettingsAuditService', () => {
  it('writes action settings.changed with the actor, key, version, reason and the two numbers', async () => {
    const { service, publish } = build();

    service.recordChange({
      actorUserId: 'admin-1',
      key: 'auth.pushMaxSubscriptionsPerUser',
      action: SettingChangeAction.Update,
      version: 3,
      reason: 'raise',
      oldValue: '10',
      newValue: '20',
    });
    await Promise.resolve();

    const line = JSON.stringify(lastPayload(publish));
    expect(line).toContain('settings.changed');
    expect(line).toContain('admin-1');
    expect(line).toContain('auth.pushMaxSubscriptionsPerUser');
    expect(line).toContain('"oldValue":"10"');
    expect(line).toContain('"newValue":"20"');
  });

  it('never writes the value of a secret-like key', async () => {
    const { service, publish } = build();

    service.recordChange({
      actorUserId: 'admin-1',
      key: 'auth.captchaSecretKey',
      action: SettingChangeAction.Update,
      version: 2,
      reason: 'rotate',
      oldValue: 'old-value-must-not-leak',
      newValue: 'new-value-must-not-leak',
    });
    await Promise.resolve();

    const line = JSON.stringify(lastPayload(publish));
    expect(line).toContain('auth.captchaSecretKey');
    expect(line).not.toContain('must-not-leak');
    expect(line).not.toContain('oldValue');
    expect(line).not.toContain('newValue');
  });

  it('writes neither the value nor the reason of a confidential key', async () => {
    const { service, publish } = build();

    service.recordChange({
      actorUserId: 'admin-1',
      key: 'auth.deepResearchGrossMarginBps',
      action: SettingChangeAction.Update,
      version: 2,
      reason: 'reason-must-not-leak',
      oldValue: 'old-value-must-not-leak',
      newValue: 'new-value-must-not-leak',
    });
    await Promise.resolve();

    const line = JSON.stringify(lastPayload(publish));
    expect(line).toContain('auth.deepResearchGrossMarginBps');
    expect(line).toContain('admin-1');
    expect(line).not.toContain('must-not-leak');
    expect(line).not.toContain('oldValue');
    expect(line).not.toContain('newValue');
    expect(line).not.toContain('reason');
  });

  it('never throws when the broker is down', () => {
    const publish = vi.fn().mockRejectedValue(new Error('broker down'));
    const service = new TunableSettingsAuditService({ publish } as never);
    expect(() =>
      service.recordChange({
        actorUserId: 'a',
        key: 'auth.x',
        action: SettingChangeAction.Reset,
        version: 1,
        reason: 'r',
        oldValue: '1',
        newValue: null,
      }),
    ).not.toThrow();
  });

  it.each([
    ['auth.captchaSecretKey', true],
    ['auth.apiKeyRotationDays', true],
    ['auth.resetTokenTtlSeconds', true],
    ['auth.refreshReuseGraceMs', false],
    ['auth.pushMaxSubscriptionsPerUser', false],
  ])('classifies %s as secret-like: %s', (key, expected) => {
    expect(isSecretLikeSettingKey(key)).toBe(expected);
  });
});
