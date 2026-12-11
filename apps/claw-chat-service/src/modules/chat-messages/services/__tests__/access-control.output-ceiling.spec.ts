import type { PaygMeter } from '@claw/shared-entitlements';
import { vi } from 'vitest';

import { AccessControlService } from '../access-control.service';

const getEntitlements = vi.fn();

vi.mock('@claw/shared-entitlements', async () => {
  const actual = await vi.importActual('@claw/shared-entitlements');
  return {
    ...actual,
    EntitlementsAdapter: vi.fn(function () {
      return { getEntitlements: (...args: unknown[]) => getEntitlements(...args) };
    }),
  };
});

vi.mock('../../../../app/config/app.config', () => ({
  AppConfig: { get: vi.fn().mockReturnValue({ AUTH_SERVICE_URL: 'http://auth:4001' }) },
}));

const entitlements = (used: number) => ({
  userId: 'u1',
  role: 'USER',
  isAdmin: false,
  permissions: ['CHAT_USE'],
  quota: { dailyLimit: 20_000, used, remaining: Math.max(0, 20_000 - used), unlimited: false },
});

describe('AccessControlService.resolveOutputCeiling', () => {
  const service = new AccessControlService({} as unknown as PaygMeter);

  beforeEach(() => {
    getEntitlements.mockReset();
  });

  it('answers what is left after the prompt', async () => {
    getEntitlements.mockResolvedValue(entitlements(19_000));

    await expect(service.resolveOutputCeiling('u1', 400)).resolves.toBe(600);
  });

  // Live, 2026-12-11: five sends passed the entry gate together, four used the day up, and the
  // fifth sent max_tokens=0 to three providers and reported "the picked model failed".
  it.each([
    ['the window is used up', 21_000],
    ['less than a useful reply is left', 19_990],
  ])('refuses with the quota error, never a zero ceiling, when %s', async (_name, used) => {
    getEntitlements.mockResolvedValue(entitlements(used));

    await expect(service.resolveOutputCeiling('u1', 5)).rejects.toMatchObject({
      code: 'QUOTA_DAILY_EXCEEDED',
      status: 429,
    });
  });

  it('puts no ceiling when the entitlements cannot be read', async () => {
    getEntitlements.mockRejectedValue(new Error('auth is down'));

    await expect(service.resolveOutputCeiling('u1', 5)).resolves.toBeNull();
  });
});
