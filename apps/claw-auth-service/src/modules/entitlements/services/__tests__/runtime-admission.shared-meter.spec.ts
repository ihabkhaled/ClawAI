import { type Mock, vi } from 'vitest';
import { ModelCostClass, Permission, QuotaWindow, UserRole } from '@claw/shared-types';

import { RuntimeAdmissionService } from '../runtime-admission.service';
import { RUNTIME_ADMISSION_RESERVE_LUA } from '../../constants/runtime-admission.constants';
import { type EntitlementsService } from '../entitlements.service';
import { type RedisService } from '../../../../infrastructure/redis/redis.service';
import { type UserEntitlements } from '../../types/entitlements.types';
import { type ModelRateClient } from '../../../credit/clients/model-rate.client';
import { BusinessException } from '../../../../common/errors';

/**
 * One meter for web and agent (shared-meter plan M1.1 and M1.6).
 *
 * Measured on the local stack on 2026-11-30: a run with 2,864 real tokens moved
 * the enforced day counter by 6,974, because admission added its estimate to
 * the day key web chat uses and never settled it; and a user over the weekly
 * limit was refused by the web (429) while a headless agent run completed.
 *
 * Admission now only reads. Redis is stood in for by a fake that follows the
 * script's contract; scripts/qa/live-shared-meter.mjs proves the real script.
 */

type EvalCall = { script: string; keys: string[]; args: string[] };

function fakeRedis(): {
  calls: EvalCall[];
  eval: Mock;
  del: Mock;
  records: Map<string, { fingerprint: string; ack: string }>;
} {
  const calls: EvalCall[] = [];
  const records = new Map<string, { fingerprint: string; ack: string }>();
  const evaluate = vi.fn(async (script: string, numberOfKeys: number, ...rest: string[]) => {
    const keys = rest.slice(0, numberOfKeys);
    const args = rest.slice(numberOfKeys);
    calls.push({ script, keys, args });
    const [fingerprint = '', refusal = '', , ack = ''] = args;
    const prior = records.get(String(keys[0]));
    if (prior !== undefined) {
      return prior.fingerprint === fingerprint
        ? ['REPLAY', prior.ack]
        : ['CONFLICT', 'RUNTIME_ADMISSION_CONFLICT'];
    }
    if (refusal !== '') return ['DENIED', refusal];
    records.set(String(keys[0]), { fingerprint, ack });
    return ['OK', ack];
  });
  const del = vi.fn(async (key: string) => (records.delete(key) ? 1 : 0));
  return { calls, eval: evaluate, del, records };
}

type Window = { window: QuotaWindow; limit: number | null; used: number };

function windows(day: number, week: number, month: number): Window[] {
  return [
    { window: QuotaWindow.DAY, limit: 20_000, used: day },
    { window: QuotaWindow.WEEK, limit: 60_000, used: week },
    { window: QuotaWindow.MONTH, limit: 200_000, used: month },
  ];
}

function entitlement(overrides: Partial<UserEntitlements> = {}): UserEntitlements {
  return {
    userId: 'user-00000001',
    role: UserRole.USER,
    isAdmin: false,
    permissions: [Permission.AGENT_USE, Permission.CHAT_USE],
    plan: null,
    modelAccessMode: 'ALLOW_ALL',
    allowedCostClasses: [],
    hasPaygCredit: false,
    allowedModels: [],
    allowedProviders: [],
    quota: {
      dailyLimit: 20_000,
      used: 100,
      remaining: 19_900,
      windows: windows(100, 100, 100),
      unlimited: false,
      adminBypass: false,
    },
    ...overrides,
  } as UserEntitlements;
}

const quota = (list: Window[]): UserEntitlements['quota'] => ({
  dailyLimit: 20_000,
  used: list[0]?.used ?? 0,
  remaining: Math.max(0, 20_000 - (list[0]?.used ?? 0)),
  windows: list,
  unlimited: false,
  adminBypass: false,
});

const input = {
  userId: 'user-00000001',
  requestId: 'req-00000001',
  provider: 'GEMINI',
  model: 'gemini-2.5-flash',
  estimatedTokens: 4_110,
};

describe('RuntimeAdmissionService on the shared meter', () => {
  let redis: ReturnType<typeof fakeRedis>;
  let entitlements: { getEnforcedForUser: Mock };
  let findRate: Mock;
  let service: RuntimeAdmissionService;

  beforeEach(() => {
    redis = fakeRedis();
    entitlements = { getEnforcedForUser: vi.fn().mockResolvedValue(entitlement()) };
    findRate = vi.fn().mockResolvedValue(null);
    service = new RuntimeAdmissionService(
      entitlements as unknown as EntitlementsService,
      { getClient: () => ({ eval: redis.eval, del: redis.del }) } as unknown as RedisService,
      { findRate } as unknown as ModelRateClient,
    );
  });

  describe('admission only reads (M1.1)', () => {
    it('adds nothing to any quota counter', async () => {
      await service.reserve(input);

      expect(RUNTIME_ADMISSION_RESERVE_LUA).not.toMatch(/INCRBY/iu);
      expect(redis.calls).toHaveLength(1);
      expect(redis.calls[0]?.keys).toHaveLength(1);
      expect(redis.calls[0]?.keys.join(' ')).not.toContain('quota:');
    });

    it('admits a run whose estimate is larger than what is left: the call gate clamps it', async () => {
      entitlements.getEnforcedForUser.mockResolvedValue(
        entitlement({ quota: quota(windows(19_000, 19_000, 19_000)) }),
      );

      await expect(service.reserve(input)).resolves.toMatchObject({ replayed: false });
    });

    it.each([
      ['day', windows(20_000, 100, 100), 'QUOTA_DAILY_EXCEEDED'],
      ['week', windows(100, 60_001, 100), 'QUOTA_WEEKLY_EXCEEDED'],
      ['month', windows(100, 100, 200_000), 'QUOTA_MONTHLY_EXCEEDED'],
    ])('refuses when the %s window is used up, with the web code', async (_name, list, code) => {
      entitlements.getEnforcedForUser.mockResolvedValue(entitlement({ quota: quota(list) }));

      await expect(service.reserve(input)).rejects.toMatchObject({ code, status: 429 });
      expect(redis.records.size).toBe(0);
    });

    it('names the window that is furthest over, as the web gate does', async () => {
      entitlements.getEnforcedForUser.mockResolvedValue(
        entitlement({ quota: quota(windows(20_000, 60_500, 100)) }),
      );

      await expect(service.reserve(input)).rejects.toMatchObject({ code: 'QUOTA_WEEKLY_EXCEEDED' });
    });

    it('treats a null limit as unlimited and 0 as disabled', async () => {
      entitlements.getEnforcedForUser.mockResolvedValue(
        entitlement({
          quota: quota([
            { window: QuotaWindow.DAY, limit: 20_000, used: 0 },
            { window: QuotaWindow.WEEK, limit: null, used: 9_999_999 },
          ]),
        }),
      );
      await expect(service.reserve(input)).resolves.toMatchObject({ replayed: false });

      entitlements.getEnforcedForUser.mockResolvedValue(
        entitlement({ quota: quota([{ window: QuotaWindow.MONTH, limit: 0, used: 0 }]) }),
      );
      await expect(service.reserve({ ...input, requestId: 'req-00000002' })).rejects.toMatchObject({
        code: 'QUOTA_MONTHLY_EXCEEDED',
      });
    });

    it('falls back to the day figures when there is no windows list', async () => {
      entitlements.getEnforcedForUser.mockResolvedValue(
        entitlement({
          quota: {
            dailyLimit: 500,
            used: 500,
            remaining: 0,
            windows: [],
            unlimited: false,
            adminBypass: false,
          },
        }),
      );

      await expect(service.reserve(input)).rejects.toMatchObject({ code: 'QUOTA_DAILY_EXCEEDED' });
    });

    it('refuses when the monthly provider cost is reached, with its own code', async () => {
      entitlements.getEnforcedForUser.mockResolvedValue(
        entitlement({
          quota: { ...quota(windows(100, 100, 100)), providerCostReached: true },
        }),
      );

      await expect(service.reserve(input)).rejects.toMatchObject({
        code: 'PROVIDER_COST_BUDGET_EXCEEDED',
        status: 429,
        message: 'Monthly usage limit of your plan reached',
      });
      expect(redis.records.size).toBe(0);
    });

    it('names the money limit first when both are reached, as the web chat does', async () => {
      entitlements.getEnforcedForUser.mockResolvedValue(
        entitlement({
          quota: { ...quota(windows(20_000, 100, 100)), providerCostReached: true },
        }),
      );

      await expect(service.reserve(input)).rejects.toMatchObject({
        code: 'PROVIDER_COST_BUDGET_EXCEEDED',
      });
    });

    it('does not apply the money limit to an administrator', async () => {
      entitlements.getEnforcedForUser.mockResolvedValue(
        entitlement({
          isAdmin: true,
          role: UserRole.ADMIN,
          quota: {
            ...quota(windows(100, 100, 100)),
            unlimited: true,
            adminBypass: true,
            providerCostReached: true,
          },
        }),
      );

      await expect(service.reserve(input)).resolves.toMatchObject({ adminBypass: true });
    });

    it('never refuses an administrator, whatever the counters say', async () => {
      entitlements.getEnforcedForUser.mockResolvedValue(
        entitlement({
          isAdmin: true,
          role: UserRole.ADMIN,
          quota: {
            dailyLimit: 0,
            used: 999,
            remaining: 0,
            windows: [],
            unlimited: true,
            adminBypass: true,
          },
        }),
      );

      await expect(service.reserve(input)).resolves.toMatchObject({ adminBypass: true });
    });

    it('answers a replayed start from its record even after the run used the allowance up', async () => {
      await service.reserve(input);
      entitlements.getEnforcedForUser.mockResolvedValue(
        entitlement({ quota: quota(windows(20_000, 100, 100)) }),
      );

      await expect(service.reserve(input)).resolves.toMatchObject({ replayed: true });
    });

    it('keeps the reason of an expired trial', async () => {
      entitlements.getEnforcedForUser.mockRejectedValue(
        new BusinessException('Plan trial expired', 'PLAN_TRIAL_EXPIRED', 403),
      );

      await expect(service.reserve(input)).rejects.toMatchObject({ code: 'PLAN_TRIAL_EXPIRED' });
    });

    it('release forgets the admission and touches no counter, so a retry is judged again', async () => {
      await service.reserve(input);

      await service.release({ userId: input.userId, requestId: input.requestId });
      await service.release({ userId: input.userId, requestId: input.requestId });

      expect(redis.records.size).toBe(0);
      expect(redis.calls).toHaveLength(1);
      expect(redis.del.mock.calls.flat().join(' ')).not.toContain('quota:');
    });
  });

  describe('AUTO runs (M1.6)', () => {
    const auto = { ...input, provider: 'AUTO', model: 'AUTO' };
    const costClassPlan = (): UserEntitlements =>
      entitlement({
        modelAccessMode: 'ALLOW_COST_CLASSES',
        allowedCostClasses: [ModelCostClass.FREE, ModelCostClass.CHEAP],
      });

    it('admits AUTO on a cost-class plan when the caller routes with the plan', async () => {
      entitlements.getEnforcedForUser.mockResolvedValue(costClassPlan());

      await expect(service.reserve(auto, { routingCarriesPlan: true })).resolves.toMatchObject({
        replayed: false,
      });
      // The sentinel is not a model: it must never be priced as one.
      expect(findRate).not.toHaveBeenCalled();
    });

    it('still refuses AUTO for a caller that does not send the plan to routing', async () => {
      entitlements.getEnforcedForUser.mockResolvedValue(costClassPlan());

      await expect(service.reserve(auto)).rejects.toMatchObject({ code: 'RUNTIME_MODEL_DENIED' });
    });

    it.each([
      ['DENY_ALL', { modelAccessMode: 'DENY_ALL' }],
      [
        'a cost-class plan with no class',
        { modelAccessMode: 'ALLOW_COST_CLASSES', allowedCostClasses: [] },
      ],
      ['an allow list with no primary model', { modelAccessMode: 'ALLOW_LIST', allowedModels: [] }],
    ])('refuses AUTO when the plan grants nothing: %s', async (_name, overrides) => {
      entitlements.getEnforcedForUser.mockResolvedValue(
        entitlement(overrides as Partial<UserEntitlements>),
      );

      await expect(service.reserve(auto, { routingCarriesPlan: true })).rejects.toMatchObject({
        code: 'RUNTIME_MODEL_DENIED',
      });
    });

    it('does not let the plan-routing flag widen a named model', async () => {
      entitlements.getEnforcedForUser.mockResolvedValue(costClassPlan());

      await expect(service.reserve(input, { routingCarriesPlan: true })).rejects.toMatchObject({
        code: 'RUNTIME_MODEL_DENIED',
      });
    });
  });
});
