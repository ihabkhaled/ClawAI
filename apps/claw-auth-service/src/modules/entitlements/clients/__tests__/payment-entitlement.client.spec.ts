import { vi } from 'vitest';
import { Test } from '@nestjs/testing';
import { CachedSettingsReader } from '@claw/shared-settings';
import { HttpMethod, SubscriptionStatus } from '@claw/shared-types';
import { httpRequest } from '@claw/shared-utilities';

import { AppConfig } from '../../../../app/config/app.config';
import {
  createLoadedSettingsReader,
  storedRow,
} from '../../../tunable-settings/__tests__/support/settings-reader.helper';
import { authSettingsRegistry } from '../../../tunable-settings/settings/auth.settings';
import { PaymentEntitlementClient } from '../payment-entitlement.client';

vi.mock('@claw/shared-utilities', () => ({
  httpRequest: vi.fn(),
}));
vi.mock('../../../../app/config/app.config');

describe('PaymentEntitlementClient', () => {
  let client: PaymentEntitlementClient;

  beforeEach(async () => {
    vi.clearAllMocks();
    vi.mocked(AppConfig.get).mockReturnValue({
      PAYMENT_SERVICE_URL: 'http://payment-service:4018',
      INTER_SERVICE_AUTH_TOKEN: 'service-token-with-at-least-32-characters',
    } as ReturnType<typeof AppConfig.get>);
    client = await buildClient();
  });

  async function buildClient(
    load?: Parameters<typeof createLoadedSettingsReader>[0],
  ): Promise<PaymentEntitlementClient> {
    const module = await Test.createTestingModule({
      providers: [
        PaymentEntitlementClient,
        { provide: CachedSettingsReader, useValue: await createLoadedSettingsReader(load) },
      ],
    }).compile();
    return module.get(PaymentEntitlementClient);
  }

  it('sends the timeout setting with the request, as it is when the request is made', async () => {
    vi.mocked(httpRequest).mockResolvedValue({ ok: true, status: 200, data: paidEntitlement() });
    const tuned = await buildClient(async () => [
      storedRow(authSettingsRegistry.settings.paymentEntitlementTimeoutMs.key, '12000'),
    ]);

    await tuned.getAuthoritativeEntitlement('user-1');

    expect(httpRequest).toHaveBeenCalledWith(expect.objectContaining({ timeoutMs: 12_000 }));
  });

  it('uses service authentication and validates the authoritative response', async () => {
    vi.mocked(httpRequest).mockResolvedValue({
      ok: true,
      status: 200,
      data: paidEntitlement(),
    });

    await expect(client.getAuthoritativeEntitlement('user-1')).resolves.toMatchObject({
      hasPaidEntitlement: true,
      planId: 'plan-1',
    });
    expect(httpRequest).toHaveBeenCalledWith({
      url: 'http://payment-service:4018/api/v1/internal/payments/users/user-1/entitlement',
      method: HttpMethod.GET,
      headers: {
        Authorization: 'Service service-token-with-at-least-32-characters',
      },
      timeoutMs: 5000,
    });
  });

  it('rejects a response for a different user', async () => {
    vi.mocked(httpRequest).mockResolvedValue({
      ok: true,
      status: 200,
      data: paidEntitlement({ userId: 'user-2' }),
    });

    await expect(client.getAuthoritativeEntitlement('user-1')).rejects.toThrow(
      'Payment entitlement response invalid',
    );
  });

  it('rejects malformed and non-success responses', async () => {
    vi.mocked(httpRequest).mockResolvedValueOnce({
      ok: true,
      status: 200,
      data: { hasPaidEntitlement: true },
    });
    await expect(client.getAuthoritativeEntitlement('user-1')).rejects.toThrow(
      'Payment entitlement response invalid',
    );

    vi.mocked(httpRequest).mockResolvedValueOnce({
      ok: false,
      status: 503,
      data: null,
    });
    await expect(client.getAuthoritativeEntitlement('user-1')).rejects.toThrow(
      'Payment entitlement lookup failed',
    );
  });
});

function paidEntitlement(overrides: Record<string, unknown> = {}) {
  return {
    userId: 'user-1',
    subscriptionId: 'subscription-1',
    hasPaidEntitlement: true,
    planId: 'plan-1',
    planSlug: 'pro',
    planPriceVersionId: 'price-1',
    subscriptionStatus: SubscriptionStatus.ACTIVE,
    effectiveAt: '2026-07-26T12:00:00.000Z',
    entitlementValidUntil: '2026-08-26T12:00:00.000Z',
    ...overrides,
  };
}
