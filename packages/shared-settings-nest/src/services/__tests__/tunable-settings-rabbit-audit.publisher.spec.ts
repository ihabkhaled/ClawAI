import { vi } from 'vitest';

import { buildOptions } from '../../__tests__/support/module-options.helper';
import { TunableSettingsRabbitAuditPublisher } from '../tunable-settings-rabbit-audit.publisher';

describe('TunableSettingsRabbitAuditPublisher', () => {
  it('sends the audit line to the server-logs pipeline under the service name it was given', async () => {
    const publish = vi.fn().mockResolvedValue(undefined);
    const publisher = new TunableSettingsRabbitAuditPublisher({ publish } as never, buildOptions());

    publisher.publish({
      message: 'Setting demo.limit update to version 2',
      action: 'settings.changed',
      actorUserId: 'admin-1',
      metadata: { key: 'demo.limit', version: 2 },
    });
    await Promise.resolve();

    expect(publish).toHaveBeenCalledTimes(1);
    const [, payload] = publish.mock.calls[0] as [string, Record<string, unknown>];
    expect(payload).toMatchObject({
      serviceName: 'demo-service',
      service: 'TunableSettingsAuditService',
      action: 'settings.changed',
      userId: 'admin-1',
      message: 'Setting demo.limit update to version 2',
      metadata: { key: 'demo.limit', version: 2 },
    });
  });

  it('never fails the change when the broker is down', async () => {
    const publish = vi.fn().mockRejectedValue(new Error('broker down'));
    const publisher = new TunableSettingsRabbitAuditPublisher({ publish } as never, buildOptions());

    expect(() =>
      publisher.publish({ message: 'm', action: 'a', actorUserId: 'u', metadata: {} }),
    ).not.toThrow();
    await Promise.resolve();
  });
});
