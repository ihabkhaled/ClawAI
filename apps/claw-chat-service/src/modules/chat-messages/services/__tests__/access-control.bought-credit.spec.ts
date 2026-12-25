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

const entitlements = (boughtCreditContinues: boolean) => ({
  userId: 'u1',
  role: 'USER',
  isAdmin: false,
  permissions: ['CHAT_USE'],
  quota: {
    dailyLimit: 1_000,
    used: 1_000,
    remaining: 0,
    unlimited: false,
    adminBypass: false,
    ...(boughtCreditContinues ? { boughtCreditContinues } : {}),
  },
});

const step = { userId: 'u1', promptTokens: 50, requestedMaxOutputTokens: 100 };

const reserve = (provider: string): Parameters<AccessControlService['reserveCredit']>[0] =>
  ({ ...step, provider, model: 'm', requestId: 'r1' }) as unknown as Parameters<
    AccessControlService['reserveCredit']
  >[0];

describe('AccessControlService - bought credit past the token windows', () => {
  const payg = { reserve: vi.fn().mockResolvedValue({ metered: true }) };
  const service = new AccessControlService(payg as unknown as PaygMeter);

  beforeEach(() => {
    getEntitlements.mockReset().mockResolvedValue(entitlements(true));
    payg.reserve.mockClear();
  });

  it('checks every step of a run again, and refuses once the bought credit is spent', async () => {
    await expect(service.admitAgentCall(step)).resolves.toMatchObject({ maxOutputTokens: 100 });

    getEntitlements.mockResolvedValue(entitlements(false));

    await expect(service.admitAgentCall(step)).rejects.toMatchObject({ status: 429 });
    await expect(service.assertCanSendMessage('u1')).rejects.toMatchObject({ status: 429 });
  });

  it.each(['local-ollama', 'LLAMACPP'])(
    'refuses a %s call past the window, which the send gate let through',
    async (provider) => {
      await expect(service.assertCanSendMessage('u1')).resolves.toBeDefined();

      await expect(service.reserveCredit(reserve(provider))).rejects.toMatchObject({
        status: 429,
      });
      expect(payg.reserve).not.toHaveBeenCalled();
    },
  );

  it('does not stop a local call that was already admitted when auth cannot be reached', async () => {
    getEntitlements.mockRejectedValue(new Error('down'));

    await expect(service.reserveCredit(reserve('LLAMACPP'))).resolves.toBeDefined();
  });

  it('hands a cloud call to the credit meter, which charges it', async () => {
    await service.reserveCredit(reserve('OPENAI'));

    expect(payg.reserve).toHaveBeenCalledTimes(1);
  });
});
