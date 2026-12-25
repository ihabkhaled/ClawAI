import { PaygSurface } from '@claw/shared-types';
import type { PaygMeter, PaygPlatformCostInput } from '@claw/shared-entitlements';
import { describe, expect, it, vi } from 'vitest';

import { AccessControlService } from '../access-control.service';

vi.mock('../../../../app/config/app.config', () => ({
  AppConfig: { get: () => ({ AUTH_SERVICE_URL: 'http://auth', INTER_SERVICE_AUTH_TOKEN: 't' }) },
}));

const FEE: PaygPlatformCostInput = {
  userId: 'user-1',
  requestId: 'vendor-fee:1',
  provider: 'GROK',
  model: 'grok-4',
  surface: PaygSurface.CHAT,
  costMicroUsd: 5_000,
  occurredAt: new Date('2026-01-02T00:00:00Z'),
};

const service = (recordPlatformCost: PaygMeter['recordPlatformCost']): AccessControlService =>
  new AccessControlService({ recordPlatformCost } as unknown as PaygMeter);

describe('recordVendorToolFee', () => {
  it('sends it once when auth-service takes it', async () => {
    const record = vi.fn(async () => ({ status: 'RECORDED' }) as const);
    await service(record).recordVendorToolFee(FEE);
    expect(record).toHaveBeenCalledTimes(1);
    expect(record).toHaveBeenCalledWith(FEE);
  });

  it('sends the same record once more when auth-service did not answer, and never throws', async () => {
    const record = vi.fn(async () => ({ status: 'KEEP', httpStatus: null }) as const);
    await expect(service(record).recordVendorToolFee(FEE)).resolves.toBeUndefined();
    expect(record.mock.calls).toEqual([[FEE], [FEE]]);
  });
});
