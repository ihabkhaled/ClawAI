import { describe, expect, it, vi } from 'vitest';
import { PAYG_ENABLED_SETTING_KEY } from '@claw/shared-constants';
import { UserRole } from '@claw/shared-types';

import { type AuthRepository } from '../../../auth/repositories/auth.repository';
import { type SystemSettingService } from '../../../system-settings/services/system-setting.service';
import { PAYG_PILOT_USERS_SETTING_KEY } from '../../constants/credit.constants';
import { type CreditGrantService } from '../credit-grant.service';
import { type CreditPlanCeilingService } from '../credit-plan-ceiling.service';
import { CreditStartGateService } from '../credit-start-gate.service';

type Case = {
  role?: UserRole;
  unknownUser?: boolean;
  reached?: boolean;
  switchOn?: boolean;
  pilots?: string;
  bought?: bigint;
};

function gate(options: Case): CreditStartGateService {
  const ceiling = {
    isReached: vi.fn().mockResolvedValue(options.reached ?? true),
    refusal: vi.fn().mockReturnValue(new Error('PROVIDER_COST_BUDGET_EXCEEDED')),
  } as unknown as CreditPlanCeilingService;
  const grants = {
    ensureCurrentPeriod: vi.fn().mockResolvedValue({
      wallet: { purchasedMicroUsd: options.bought ?? 0n, reservedMicroUsd: 0n, grantMicroUsd: 0n },
    }),
  } as unknown as CreditGrantService;
  const settings = {
    isEnabled: vi.fn(async (key: string) =>
      key === PAYG_ENABLED_SETTING_KEY ? (options.switchOn ?? false) : false,
    ),
    get: vi.fn(async (key: string) =>
      key === PAYG_PILOT_USERS_SETTING_KEY ? (options.pilots ?? null) : null,
    ),
  } as unknown as SystemSettingService;
  const users = {
    findUserById: vi
      .fn()
      .mockResolvedValue(
        options.unknownUser === true ? null : { role: options.role ?? UserRole.USER },
      ),
  } as unknown as AuthRepository;
  return new CreditStartGateService(ceiling, grants, settings, users);
}

const REQUEST = { userId: 'user-1', expectedCostMicroUsd: 100 };

describe('CreditStartGateService', () => {
  it.each<[string, Case]>([
    ['under the limit', { reached: false }],
    ['an administrator', { role: UserRole.ADMIN }],
    ['bought credit with the switch on', { switchOn: true, bought: 100n }],
    ['bought credit for a pilot user', { pilots: 'other, user-1', bought: 100n }],
  ])('lets %s start', async (_name, options) => {
    await expect(gate(options).assertMayStart(REQUEST)).resolves.toBeUndefined();
  });

  it.each<[string, Case]>([
    ['no bought credit', { switchOn: true }],
    ['bought credit below the expected cost', { switchOn: true, bought: 99n }],
    ['bought credit while charging is off', { bought: 100n }],
    ['a user who is not on the pilot list', { pilots: 'other', bought: 100n }],
  ])('refuses %s', async (_name, options) => {
    await expect(gate(options).assertMayStart(REQUEST)).rejects.toThrow(
      'PROVIDER_COST_BUDGET_EXCEEDED',
    );
  });

  it('refuses a user that does not exist', async () => {
    await expect(
      gate({ unknownUser: true, reached: false }).assertMayStart(REQUEST),
    ).rejects.toMatchObject({ code: 'ENTITY_NOT_FOUND' });
  });
});
