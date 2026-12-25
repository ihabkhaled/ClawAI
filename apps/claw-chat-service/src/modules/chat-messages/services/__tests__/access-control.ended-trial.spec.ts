import { HttpStatus } from '@nestjs/common';
import {
  EntitlementsRequestError,
  hasPlanFeature,
  type PaygMeter,
} from '@claw/shared-entitlements';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { currentCreditTurn, runInCreditTurn } from '../../utilities/credit-turn.utility';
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

const over = () => new EntitlementsRequestError(HttpStatus.FORBIDDEN, 'PLAN_TRIAL_EXPIRED');
const carried = {
  userId: 'u1',
  role: 'USER',
  isAdmin: false,
  permissions: ['CHAT_USE'],
  featureAccess: { allowResearchMode: true, allowCompareMode: true },
  plan: { slug: 'free', featureGates: { allowResearchMode: true, allowJudgeMode: true } },
  hasPaygCredit: true,
  quota: { dailyLimit: 1_000, used: 0, remaining: 1_000, unlimited: false, adminBypass: false },
};

describe('AccessControlService: an ended trial on bought credit', () => {
  const service = new AccessControlService({} as PaygMeter);
  // auth-service: the plain read refuses; the credit read answers while bought credit is left.
  const account = (creditLeft: boolean): void => {
    getEntitlements.mockImplementation(async (_id: string, options?: { creditPays?: boolean }) =>
      options?.creditPays === true && creditLeft ? carried : Promise.reject(over()),
    );
  };

  beforeEach(() => {
    getEntitlements.mockReset();
  });

  it('passes a turn bought credit pays, with every plan feature off', async () => {
    account(true);

    await runInCreditTurn(async () => {
      await expect(service.assertCanSendMessage('u1')).resolves.toMatchObject({
        featureAccess: { allowResearchMode: false, allowCompareMode: false },
      });
      expect(currentCreditTurn()?.carried).toBe(true);
    });
  });

  it('leaves no plan feature through any door the gates read', async () => {
    account(true);

    await runInCreditTurn(async () => {
      const entitlements = await service.assertCanSendMessage('u1');
      for (const feature of ['allowResearchMode', 'allowJudgeMode'] as const) {
        expect(hasPlanFeature(entitlements, feature)).toBe(false);
      }
      await expect(
        service.assertCanSendMessage('u1', { requireFeature: 'allowJudgeMode' }),
      ).rejects.toMatchObject({ status: HttpStatus.FORBIDDEN });
    });
  });

  it('never carries it to a local model, which takes no hold', async () => {
    account(true);

    await runInCreditTurn(async () => {
      await expect(
        service.assertCanSendMessage('u1', { provider: 'local-ollama', model: 'llama3' }),
      ).rejects.toMatchObject({ status: HttpStatus.FORBIDDEN });
    });
  });

  it.each([true, false])(
    'refuses the local call of an ended trial when no turn carries it (credit left: %s)',
    async (creditLeft) => {
      account(creditLeft);
      const reserve = vi.fn();
      const metered = new AccessControlService({ reserve } as unknown as PaygMeter);
      const call = { userId: 'u1', provider: 'local-ollama', model: 'llama3' };

      await expect(metered.reserveCredit(call as never)).rejects.toMatchObject({
        code: 'PLAN_TRIAL_EXPIRED',
      });
      await expect(
        runInCreditTurn(async () => metered.reserveCredit(call as never)),
      ).rejects.toMatchObject({ code: 'PLAN_TRIAL_EXPIRED' });
      expect(reserve).not.toHaveBeenCalled();
    },
  );

  it('refuses outside such a turn, without asking for the credit read', async () => {
    account(true);

    await expect(service.assertCanSendMessage('u1')).rejects.toMatchObject({
      status: HttpStatus.FORBIDDEN,
    });
    expect(getEntitlements).toHaveBeenCalledTimes(1);
  });

  it('refuses the turn when the credit is used up, or charging is off', async () => {
    account(false);

    await runInCreditTurn(async () => {
      await expect(service.assertCanSendMessage('u1')).rejects.toMatchObject({
        status: HttpStatus.FORBIDDEN,
      });
    });
  });
});
