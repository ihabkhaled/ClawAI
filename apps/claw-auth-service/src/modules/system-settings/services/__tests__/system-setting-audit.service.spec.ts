import { vi } from 'vitest';

import { SystemSettingAuditService } from '../system-setting-audit.service';

function build() {
  const publish = vi.fn().mockResolvedValue(undefined);
  return { service: new SystemSettingAuditService({ publish } as never), publish };
}

const lastLine = (publish: ReturnType<typeof vi.fn>): string =>
  JSON.stringify(publish.mock.calls.at(-1)?.[1]);

describe('SystemSettingAuditService', () => {
  it('writes who changed which setting to what', async () => {
    const { service, publish } = build();
    service.recordChange('admin-1', 'deep_research.public', 'true');
    await Promise.resolve();
    const line = lastLine(publish);
    expect(line).toContain('system-setting.changed');
    expect(line).toContain('admin-1');
    expect(line).toContain('deep_research.public');
    expect(line).toContain('"newValue":"true"');
  });

  it('never writes the value of a security setting', async () => {
    const { service, publish } = build();
    service.recordChange('admin-1', 'security.turnstile.secretKey', 'secret-must-not-leak');
    await Promise.resolve();
    const line = lastLine(publish);
    expect(line).toContain('security.turnstile.secretKey');
    expect(line).not.toContain('secret-must-not-leak');
  });

  it('never fails the change when the log pipeline is down', () => {
    const publish = vi.fn().mockRejectedValue(new Error('broker down'));
    const service = new SystemSettingAuditService({ publish } as never);
    expect(() => service.recordChange('admin-1', 'deep_research.public', 'false')).not.toThrow();
  });
});
