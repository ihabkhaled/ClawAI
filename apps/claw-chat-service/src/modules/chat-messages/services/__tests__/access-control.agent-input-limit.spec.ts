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

const entitlements = (limit: number | null | undefined, isAdmin = false) => ({
  userId: 'u1',
  isAdmin,
  plan: { limits: limit === undefined ? {} : { maxInputTokensPerCall: limit } },
});

describe('AccessControlService - the plan input limit of one agent call', () => {
  const service = new AccessControlService({} as unknown as PaygMeter);
  const read = (user: string, provider = 'OPENROUTER'): Promise<number | null> =>
    service.agentInputTokenLimit(user, provider);

  beforeEach(() => {
    getEntitlements.mockReset();
  });

  it('is the limit the plan carries', async () => {
    getEntitlements.mockResolvedValue(entitlements(32_000));

    await expect(read('limited')).resolves.toBe(32_000);
  });

  it.each([
    ['an administrator', entitlements(32_000, true)],
    ['a plan with no limit', entitlements(null)],
    ['an older server that reports none', entitlements(undefined)],
  ])('is nothing for %s', async (label, value) => {
    getEntitlements.mockResolvedValue(value);

    await expect(read(label)).resolves.toBeNull();
  });

  it('is nothing for a local model, without asking', async () => {
    await expect(read('u1', 'local-ollama')).resolves.toBeNull();
    expect(getEntitlements).not.toHaveBeenCalled();
  });

  it('is nothing when the plan cannot be read: the server still refuses', async () => {
    getEntitlements.mockRejectedValue(new Error('down'));

    await expect(read('unreadable')).resolves.toBeNull();
  });
});
