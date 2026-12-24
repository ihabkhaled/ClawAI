import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { vi } from 'vitest';

import { EntitlementsService } from '../../../entitlements/services/entitlements.service';
import { FileTryRefundService } from '../../../entitlements/services/file-try-refund.service';
import { SettledUsagePricingService } from '../../../entitlements/services/settled-usage-pricing.service';
import { FeaturePolicyService } from '../../services/feature-policy.service';
import { FeatureUsageConsumptionService } from '../../services/feature-usage-consumption.service';
import { QuotaService } from '../../services/quota.service';
import { UnbilledThinkingService } from '../../services/unbilled-thinking.service';
import { QuotaInternalController } from '../quota-internal.controller';

vi.mock('../../../../app/config/app.config', () => ({
  AppConfig: { get: () => ({ INTER_SERVICE_AUTH_TOKEN: 'test-token' }) },
}));

// The wire contract `runWithFileAllowance` (@claw/shared-entitlements) reads: `existing` tells it to skip work
// that is running or delivered, `settled` that a delivered file was not counted.
describe('POST internal/quota/features/{reserve,settle} for file work', () => {
  const policy = { reserve: vi.fn(), consume: vi.fn(), release: vi.fn(), evaluate: vi.fn() };
  const entitlements = { getEnforcedForUser: vi.fn() };
  let app: INestApplication;
  let base: string;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [QuotaInternalController],
      providers: [
        FeatureUsageConsumptionService,
        { provide: FeaturePolicyService, useValue: policy },
        { provide: EntitlementsService, useValue: entitlements },
        { provide: QuotaService, useValue: {} },
        { provide: UnbilledThinkingService, useValue: {} },
        { provide: FileTryRefundService, useValue: {} },
        { provide: SettledUsagePricingService, useValue: { price: () => Promise.resolve(null) } },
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
    entitlements.getEnforcedForUser.mockResolvedValue({ isAdmin: false, plan: { id: 'p1' } });
  });

  const post = (path: string, body: unknown, authorization = 'Service test-token') =>
    fetch(`${base}/${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: authorization },
      body: JSON.stringify(body),
    });

  const hold = { userId: 'u1', feature: 'FILE_TRANSFORM', requestId: 'file:m1:0:0' };

  it.each([null, 'RESERVED', 'CONSUMED'])('answers the state the key was in: %s', async (state) => {
    policy.reserve.mockResolvedValue({ ok: true, reservationId: 'r1', existing: state });

    const response = await post('reserve', hold);

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      allowed: true,
      reservationId: 'r1',
      existing: state,
    });
  });

  it('answers a full day with the numbers', async () => {
    policy.reserve.mockResolvedValue({
      ok: false,
      reason: 'FEATURE_TRIAL_EXHAUSTED',
      used: 20,
      limit: 20,
    });
    policy.evaluate.mockResolvedValue({ window: 'DAY' });

    const response = await post('reserve', hold);

    await expect(response.json()).resolves.toEqual({
      allowed: false,
      reason: 'FEATURE_TRIAL_EXHAUSTED',
      used: 20,
      limit: 20,
      window: 'DAY',
    });
  });

  it('names the hour, not the day, when failed files are the reason', async () => {
    policy.reserve.mockResolvedValue({
      ok: false,
      reason: 'FEATURE_TRIAL_EXHAUSTED',
      used: 30,
      limit: 30,
      window: 'HOUR',
    });
    policy.evaluate.mockResolvedValue({ window: 'DAY' });

    const response = await post('reserve', hold);

    await expect(response.json()).resolves.toMatchObject({ used: 30, limit: 30, window: 'HOUR' });
  });

  it.each([
    ['CONSUME', 'consume', true],
    ['CONSUME', 'consume', false],
    ['RELEASE', 'release', true],
    ['RELEASE', 'release', false],
  ] as const)('%s answers whether %s changed anything: %s', async (outcome, method, settled) => {
    policy[method].mockResolvedValue(settled);

    const response = await post('settle', { reservationId: 'r1', outcome });

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ settled });
    expect(policy[method]).toHaveBeenCalledWith('r1', {});
  });

  it('refuses an unknown feature and a user token before anything is held', async () => {
    expect((await post('reserve', { ...hold, feature: 'FILE_ANYTHING' })).status).toBe(400);
    expect((await post('reserve', hold, 'Bearer test-token')).status).toBe(401);
    expect(policy.reserve).not.toHaveBeenCalled();
  });
});
