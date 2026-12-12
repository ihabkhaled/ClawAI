import { BillingGateway } from '@claw/shared-types';

import { AppConfig } from '../../../../app/config/app.config';
import { encryptGatewayToken } from '../../../../common/utilities/token-vault.utility';
import { GatewaySubscriptionCancelManager } from '../gateway-subscription-cancel.manager';

const KEY = 'a'.repeat(64);

function subscription(overrides: Record<string, unknown> = {}) {
  const base = { id: 'sub-1', userId: 'user-1', gateway: BillingGateway.PAYPAL };
  const encrypted = encryptGatewayToken('I-PROVIDER-SUB', KEY, 1, {
    userId: 'user-1',
    gateway: BillingGateway.PAYPAL,
    paymentMethodId: 'sub-1',
  });
  return { ...base, encryptedGatewaySubscriptionId: encrypted, ...overrides };
}

describe('GatewaySubscriptionCancelManager', () => {
  beforeEach(() => {
    vi.spyOn(AppConfig, 'get').mockReturnValue({
      PAYMENT_TOKEN_ENCRYPTION_KEY: KEY,
    } as never);
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('cancels a live PayPal subscription with its decrypted provider id', async () => {
    const paypal = { cancelSubscription: vi.fn().mockResolvedValue(undefined) };

    const counts = await new GatewaySubscriptionCancelManager(paypal as never).cancelAll([
      subscription() as never,
    ]);

    expect(paypal.cancelSubscription).toHaveBeenCalledWith('I-PROVIDER-SUB', 'Account deleted');
    expect(counts).toEqual({ cancelled: 1, failed: 0, skipped: 0 });
  });

  it('skips Paymob and rows without a provider id: no call to make', async () => {
    const paypal = { cancelSubscription: vi.fn() };

    const counts = await new GatewaySubscriptionCancelManager(paypal as never).cancelAll([
      subscription({ gateway: BillingGateway.PAYMOB }) as never,
      subscription({ encryptedGatewaySubscriptionId: null }) as never,
    ]);

    expect(paypal.cancelSubscription).not.toHaveBeenCalled();
    expect(counts).toEqual({ cancelled: 0, failed: 0, skipped: 2 });
  });

  it('counts a gateway failure and goes on to the next subscription', async () => {
    const paypal = {
      cancelSubscription: vi
        .fn()
        .mockRejectedValueOnce(new Error('gateway down'))
        .mockResolvedValueOnce(undefined),
    };

    const counts = await new GatewaySubscriptionCancelManager(paypal as never).cancelAll([
      subscription() as never,
      subscription({ id: 'sub-1' }) as never,
    ]);

    expect(counts).toEqual({ cancelled: 1, failed: 1, skipped: 0 });
  });

  it('counts a ciphertext bound to another row as a failure, without calling the gateway', async () => {
    const paypal = { cancelSubscription: vi.fn() };

    const counts = await new GatewaySubscriptionCancelManager(paypal as never).cancelAll([
      subscription({ userId: 'someone-else' }) as never,
    ]);

    expect(paypal.cancelSubscription).not.toHaveBeenCalled();
    expect(counts.failed).toBe(1);
  });

  it('never logs the provider id', async () => {
    const lines: string[] = [];
    const { Logger } = await import('@nestjs/common');
    vi.spyOn(Logger.prototype, 'error').mockImplementation((message: unknown) => {
      lines.push(String(message));
    });
    const paypal = { cancelSubscription: vi.fn().mockRejectedValue(new Error('I-PROVIDER-SUB')) };

    await new GatewaySubscriptionCancelManager(paypal as never).cancelAll([
      subscription() as never,
    ]);

    expect(lines.join('\n')).not.toContain('I-PROVIDER-SUB');
  });
});
