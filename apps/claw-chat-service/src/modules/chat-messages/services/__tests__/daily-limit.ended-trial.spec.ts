import { beforeEach, describe, expect, it, vi } from 'vitest';
import type * as Entitlements from '@claw/shared-entitlements';
import { EntitlementsRequestError } from '@claw/shared-entitlements';
import { DailyLimitService } from '../daily-limit.service';

const getEntitlements = vi.fn();

vi.mock('../../../../app/config/app.config', () => ({
  AppConfig: { get: () => ({ AUTH_SERVICE_URL: 'http://auth', INTER_SERVICE_AUTH_TOKEN: 't' }) },
}));
vi.mock('@claw/shared-entitlements', async (original) => ({
  ...(await original<typeof Entitlements>()),
  EntitlementsAdapter: class {
    getEntitlements = getEntitlements;
  },
}));

const trialOver = (): EntitlementsRequestError =>
  new EntitlementsRequestError(403, 'PLAN_TRIAL_EXPIRED');

describe('DailyLimitService for an ended trial', () => {
  beforeEach(() => {
    getEntitlements.mockReset();
  });

  it('asks again as a credit payer, so a buyer can open a new chat', async () => {
    const entitlements = { plan: { dailyThreadLimit: 3 } };
    getEntitlements.mockRejectedValueOnce(trialOver()).mockResolvedValueOnce(entitlements);

    await expect(new DailyLimitService().resolve('u1')).resolves.toBe(entitlements);
    expect(getEntitlements).toHaveBeenLastCalledWith('u1', { creditPays: true });
  });

  it('keeps the ended-trial refusal when auth refuses the credit too', async () => {
    getEntitlements.mockRejectedValue(trialOver());

    await expect(new DailyLimitService().resolve('u1')).rejects.toMatchObject({
      code: 'PLAN_TRIAL_EXPIRED',
    });
  });

  it('asks only once for any other failure', async () => {
    getEntitlements.mockRejectedValue(new Error('boom'));

    await expect(new DailyLimitService().resolve('u1')).rejects.toBeDefined();
    expect(getEntitlements).toHaveBeenCalledTimes(1);
  });
});
