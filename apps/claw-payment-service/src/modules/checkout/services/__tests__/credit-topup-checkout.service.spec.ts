import { type Mock, vi } from 'vitest';
import { BillingGateway, CheckoutPurpose } from '@claw/shared-types';

import { AppConfig } from '../../../../app/config/app.config';
import {
  createLoadedSettingsReader,
  storedRow,
} from '../../../tunable-settings/__tests__/support/settings-reader.helper';
import { CreditTopupCheckoutService } from '../credit-topup-checkout.service';

const INPUT = {
  userId: 'user-1',
  userEmail: 'buyer@example.com',
  packageId: 'pkg-1',
  gateway: BillingGateway.PAYPAL,
  idempotencyKey: 'idem-topup-1',
};

const CHARGE = {
  packageId: 'pkg-1',
  packageSlug: 'ten',
  packageVersionId: 'pv-1',
  creditMicroUsd: 10_000_000n,
  baseAmountMinor: 1000,
  baseCurrency: 'USD',
  chargeAmountMinor: 1000,
  chargeCurrency: 'USD',
  fxQuoteId: null,
  fxFinalRateScaled: null,
};

function sessionRow(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 'cs-topup-1',
    userId: 'user-1',
    purpose: CheckoutPurpose.CREDIT_TOPUP,
    gateway: BillingGateway.PAYPAL,
    creditPackageId: 'pkg-1',
    creditPackageVersionId: 'pv-1',
    creditMicroUsd: 10_000_000n,
    baseAmountMinor: 1000,
    baseCurrency: 'USD',
    chargeAmountMinor: 1000,
    chargeCurrency: 'USD',
    idempotencyKey: 'idem-topup-1',
    stateNonce: 'nonce',
    expiresAt: new Date('2026-12-12T10:30:00.000Z'),
    status: 'CREATED',
    ...overrides,
  };
}

describe('CreditTopupCheckoutService expiry', () => {
  let sessions: {
    create: Mock;
    findByIdempotencyKey: Mock;
    attachProviderOrder: Mock;
    markFailed: Mock;
  };

  beforeEach(() => {
    vi.spyOn(AppConfig, 'get').mockReturnValue({
      FRONTEND_URL: 'https://claw.local',
    } as ReturnType<typeof AppConfig.get>);
    sessions = {
      create: vi.fn().mockResolvedValue(sessionRow()),
      findByIdempotencyKey: vi.fn().mockResolvedValue(null),
      attachProviderOrder: vi.fn().mockResolvedValue(undefined),
      markFailed: vi.fn().mockResolvedValue(undefined),
    };
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  async function build(
    rows: ReturnType<typeof storedRow>[] = [],
  ): Promise<CreditTopupCheckoutService> {
    return new CreditTopupCheckoutService(
      sessions as never,
      { resolve: vi.fn().mockResolvedValue(CHARGE) } as never,
      {} as never,
      {
        createOrder: vi
          .fn()
          .mockResolvedValue({ orderId: 'PP-1', status: 'CREATED', approvalUrl: 'https://pp/a' }),
      } as never,
      {} as never,
      {} as never,
      await createLoadedSettingsReader(async () => rows),
    );
  }

  it('opens a top-up session for 30 minutes by default', async () => {
    const nowMs = Date.UTC(2026, 11, 12, 10, 0, 0);
    vi.spyOn(Date, 'now').mockReturnValue(nowMs);

    await (await build()).start(INPUT);

    expect(sessions.create).toHaveBeenCalledWith(
      expect.objectContaining({ expiresAt: new Date(nowMs + 1_800_000) }),
    );
  });

  it('opens it for the lifetime an admin stored', async () => {
    const nowMs = Date.UTC(2026, 11, 12, 10, 0, 0);
    vi.spyOn(Date, 'now').mockReturnValue(nowMs);

    await (await build([storedRow('payment.checkoutSessionTtlMs', '1200000')])).start(INPUT);

    expect(sessions.create).toHaveBeenCalledWith(
      expect.objectContaining({ expiresAt: new Date(nowMs + 1_200_000) }),
    );
  });
});
