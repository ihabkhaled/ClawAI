import { vi } from 'vitest';

import { QuotaInternalController } from '../quota-internal.controller';

vi.mock('../../../../app/config/app.config', () => ({
  AppConfig: { get: () => ({ INTER_SERVICE_AUTH_TOKEN: 'test-token' }) },
}));

describe('POST internal/quota/reserve and the plan limits', () => {
  const quota = { reserveForJob: vi.fn() };
  const entitlements = { resolveDailyLimit: vi.fn() };
  const controller = new QuotaInternalController(
    quota as never,
    entitlements as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
  );
  const dto = { userId: 'u1', estimatedTokens: 1_000, requestId: 'job-1' };

  beforeEach(() => vi.clearAllMocks());

  it('holds against both limits of the plan', async () => {
    entitlements.resolveDailyLimit.mockResolvedValue({
      dailyLimit: 50_000,
      providerCostCeilingMicroUsd: 300_000n,
      isAdmin: false,
    });
    await controller.reserve(dto);
    expect(quota.reserveForJob).toHaveBeenCalledWith(
      'u1',
      { dailyLimit: 50_000, providerCostCeilingMicroUsd: 300_000n },
      1_000,
      'job-1',
    );
  });

  it('never limits an administrator', async () => {
    entitlements.resolveDailyLimit.mockResolvedValue({
      dailyLimit: 0,
      providerCostCeilingMicroUsd: null,
      isAdmin: true,
    });
    await expect(controller.reserve(dto)).resolves.toMatchObject({ ok: true, estimate: 0 });
    expect(quota.reserveForJob).not.toHaveBeenCalled();
  });
});
