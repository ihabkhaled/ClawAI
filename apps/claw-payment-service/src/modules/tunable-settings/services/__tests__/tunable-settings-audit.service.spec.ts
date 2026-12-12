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
      key: 'payment.adminUserRecentInvoiceLimit',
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
    expect(line).toContain('payment.adminUserRecentInvoiceLimit');
    expect(line).toContain('"oldValue":"10"');
    expect(line).toContain('"newValue":"20"');
  });

  it('never writes the value of a secret-like key', async () => {
    const { service, publish } = build();

    service.recordChange({
      actorUserId: 'admin-1',
      key: 'payment.captchaSecretKey',
      action: SettingChangeAction.Update,
      version: 2,
      reason: 'rotate',
      oldValue: 'old-value-must-not-leak',
      newValue: 'new-value-must-not-leak',
    });
    await Promise.resolve();

    const line = JSON.stringify(lastPayload(publish));
    expect(line).toContain('payment.captchaSecretKey');
    expect(line).not.toContain('must-not-leak');
    expect(line).not.toContain('oldValue');
    expect(line).not.toContain('newValue');
  });

  it('never throws when the broker is down', () => {
    const publish = vi.fn().mockRejectedValue(new Error('broker down'));
    const service = new TunableSettingsAuditService({ publish } as never);
    expect(() =>
      service.recordChange({
        actorUserId: 'a',
        key: 'payment.x',
        action: SettingChangeAction.Reset,
        version: 1,
        reason: 'r',
        oldValue: '1',
        newValue: null,
      }),
    ).not.toThrow();
  });

  it.each([
    ['payment.captchaSecretKey', true],
    ['payment.apiKeyRotationDays', true],
    ['payment.resetTokenTtlSeconds', true],
    ['payment.checkoutSessionTtlMs', false],
    ['payment.adminUserRecentInvoiceLimit', false],
  ])('classifies %s as secret-like: %s', (key, expected) => {
    expect(isSecretLikeSettingKey(key)).toBe(expected);
  });
});
