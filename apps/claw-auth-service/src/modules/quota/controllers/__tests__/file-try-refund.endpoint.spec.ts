import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { vi } from 'vitest';

import { EntitlementsService } from '../../../entitlements/services/entitlements.service';
import { FileTryRefundService } from '../../../entitlements/services/file-try-refund.service';
import { SettledUsagePricingService } from '../../../entitlements/services/settled-usage-pricing.service';
import { FeatureUsageConsumptionService } from '../../services/feature-usage-consumption.service';
import { QuotaService } from '../../services/quota.service';
import { UnbilledThinkingService } from '../../services/unbilled-thinking.service';
import { QuotaInternalController } from '../quota-internal.controller';

vi.mock('../../../../app/config/app.config', () => ({
  AppConfig: { get: () => ({ INTER_SERVICE_AUTH_TOKEN: 'test-token' }) },
}));

describe('POST internal/quota/features/refund-try (ADR-319)', () => {
  const refunds = { refundTurn: vi.fn() };
  const consumption = { settle: vi.fn() };
  let app: INestApplication;
  let base: string;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [QuotaInternalController],
      providers: [
        { provide: FileTryRefundService, useValue: refunds },
        { provide: SettledUsagePricingService, useValue: { price: () => Promise.resolve(null) } },
        { provide: FeatureUsageConsumptionService, useValue: consumption },
        { provide: EntitlementsService, useValue: {} },
        { provide: QuotaService, useValue: {} },
        { provide: UnbilledThinkingService, useValue: {} },
      ],
    }).compile();
    app = moduleRef.createNestApplication({ logger: false });
    await app.listen(0, '127.0.0.1');
    base = `${await app.getUrl()}/internal/quota/features`;
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    vi.clearAllMocks();
  });

  const post = (path: string, body: unknown, authorization = 'Service test-token') =>
    fetch(`${base}/${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: authorization },
      body: JSON.stringify(body),
    });

  const BODY = { userId: 'u1', userMessageId: 'msg-1', regenerateCounter: 0 };

  it('answers with what the refund service says, for the user and turn it was asked about', async () => {
    refunds.refundTurn.mockResolvedValue({ state: 'REFUNDED', tokens: 1_069, creditMicroUsd: 0 });

    const response = await post('refund-try', BODY);

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      state: 'REFUNDED',
      tokens: 1_069,
      creditMicroUsd: 0,
    });
    expect(refunds.refundTurn).toHaveBeenCalledWith('u1', {
      userMessageId: 'msg-1',
      regenerateCounter: 0,
    });
  });

  it.each([
    ['a message id with a colon, which could reach another try', { userMessageId: 'a:b' }],
    ['no user', { userId: '' }],
    ['a negative counter', { regenerateCounter: -1 }],
    ['a fractional counter', { regenerateCounter: 0.5 }],
    ['a field it does not know', { tokens: 99_999 }],
  ])('refuses %s', async (_label, change) => {
    const response = await post('refund-try', { ...BODY, ...change });

    expect(response.status).toBe(400);
    expect(refunds.refundTurn).not.toHaveBeenCalled();
  });

  it.each([
    ['no service token', ''],
    ['a user bearer token', 'Bearer test-token'],
  ])('refuses %s', async (_label, authorization) => {
    const response = await post('refund-try', BODY, authorization);

    expect(response.status).toBe(401);
    expect(refunds.refundTurn).not.toHaveBeenCalled();
  });

  it('passes the end code of a settled slot on', async () => {
    consumption.settle.mockResolvedValue(true);

    const response = await post('settle', {
      reservationId: 'h1',
      outcome: 'RELEASE',
      code: 'SCAN_REFUSED',
    });

    expect(response.status).toBe(200);
    expect(consumption.settle).toHaveBeenCalledWith('h1', 'RELEASE', { code: 'SCAN_REFUSED' });
  });

  it('refuses an end code that is not a code', async () => {
    const response = await post('settle', {
      reservationId: 'h1',
      outcome: 'RELEASE',
      code: 'scan refused; DROP',
    });

    expect(response.status).toBe(400);
  });
});
