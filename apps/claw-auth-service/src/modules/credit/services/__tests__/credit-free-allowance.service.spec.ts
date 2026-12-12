import { type Mock, vi } from 'vitest';
import { ModelCostClass, PaygSurface } from '@claw/shared-types';

import {
  createLoadedSettingsReader,
  createSettingsReader,
  storedRow,
} from '../../../tunable-settings/__tests__/support/settings-reader.helper';

import { type PlansRepository } from '../../../plans/repositories/plans.repository';
import { type CreditFreeAllowanceRepository } from '../../repositories/credit-free-allowance.repository';
import {
  type CreditFreeAllowancePolicy,
  type CreditReserveInput,
  type PaygRateSnapshot,
} from '../../types/credit.types';
import { CreditFreeAllowanceService } from '../credit-free-allowance.service';

// $1 per million input tokens, $10 per million output tokens.
const RATE: PaygRateSnapshot = {
  rates: {
    provider: 'GROK',
    model: 'grok-4',
    version: 1,
    currency: 'USD',
    inputPerMillionMicroUsd: 1_000_000,
    outputPerMillionMicroUsd: 10_000_000,
    cachedInputPerMillionMicroUsd: null,
    cacheWritePerMillionMicroUsd: null,
    reasoningPerMillionMicroUsd: null,
    imagePerUnitMicroUsd: null,
    audioPerUnitMicroUsd: null,
    videoPerUnitMicroUsd: null,
    toolCallPerUnitMicroUsd: null,
    searchCallPerUnitMicroUsd: null,
    ttsPerCharacterMicroUsd: null,
    costClass: ModelCostClass.STANDARD,
    isAdminOverride: false,
    effectiveFrom: '2026-08-29T00:00:00.000Z',
    lastVerifiedAt: null,
    source: 'SEED',
  },
  isPriced: true,
  isLocalComputeFallback: false,
  isFallbackRate: false,
};

const makeInput = (overrides: Partial<CreditReserveInput> = {}): CreditReserveInput => ({
  userId: 'user-1',
  requestId: 'req-1',
  provider: 'grok',
  model: 'grok-4',
  surface: PaygSurface.CHAT,
  workflow: null,
  promptTokens: 1000,
  cachedPromptTokens: 0,
  requestedMaxOutputTokens: 30_512,
  ...overrides,
});

const NOW = new Date('2026-10-15T12:00:00.000Z');

const makePlan = (overrides: Record<string, unknown> = {}) => ({
  id: 'plan-free',
  slug: 'free',
  creditConnectorFreeRequestsPerMonth: 2,
  monthlyProviderCostCeilingMicroUsd: 300_000n,
  creditConnectorFreeBudgetMicroUsd: null,
  creditConnectorFreeMaxModelOutputMicroUsd: null,
  ...overrides,
});

describe('CreditFreeAllowanceService', () => {
  let plans: { findEffectiveForUser: Mock; findDefault: Mock };
  let counters: { tryConsume: Mock; giveBack: Mock; adjustSpend: Mock; findTotals: Mock };
  let service: CreditFreeAllowanceService;

  const policyOf = async (): Promise<CreditFreeAllowancePolicy> => {
    const policy = await service.resolvePolicy('user-1');
    if (policy === null) {
      throw new Error('expected a policy');
    }
    return policy;
  };

  beforeEach(async () => {
    plans = {
      findEffectiveForUser: vi.fn().mockResolvedValue(makePlan()),
      findDefault: vi.fn().mockResolvedValue(null),
    };
    counters = {
      tryConsume: vi.fn().mockResolvedValue(true),
      giveBack: vi.fn().mockResolvedValue(undefined),
      adjustSpend: vi.fn().mockResolvedValue(undefined),
      findTotals: vi.fn().mockResolvedValue({ usedCount: 0, spentMicroUsd: 0n }),
    };
    service = new CreditFreeAllowanceService(
      plans as unknown as PlansRepository,
      counters as unknown as CreditFreeAllowanceRepository,
      await createLoadedSettingsReader(),
    );
  });

  describe('resolvePolicy', () => {
    it('returns the plan allowance and the per-request ceiling', async () => {
      await expect(service.resolvePolicy('user-1')).resolves.toEqual({
        limit: 2,
        requestCeilingMicroUsd: 150_000n,
        budgetMicroUsd: null,
        maxModelOutputMicroUsd: null,
      });
    });

    it('0 means disabled: no policy at all', async () => {
      plans.findEffectiveForUser.mockResolvedValue(
        makePlan({ creditConnectorFreeRequestsPerMonth: 0 }),
      );
      await expect(service.resolvePolicy('user-1')).resolves.toBeNull();
    });

    it('null means unlimited: a policy with a null limit', async () => {
      plans.findEffectiveForUser.mockResolvedValue(
        makePlan({ creditConnectorFreeRequestsPerMonth: null }),
      );
      await expect(service.resolvePolicy('user-1')).resolves.toMatchObject({ limit: null });
    });

    it('falls back to the default plan when the user has no assignment', async () => {
      plans.findEffectiveForUser.mockResolvedValue(null);
      plans.findDefault.mockResolvedValue(makePlan({ creditConnectorFreeRequestsPerMonth: 5 }));
      await expect(service.resolvePolicy('user-1')).resolves.toMatchObject({ limit: 5 });
    });

    it('is null when there is no plan at all', async () => {
      plans.findEffectiveForUser.mockResolvedValue(null);
      await expect(service.resolvePolicy('user-1')).resolves.toBeNull();
    });
  });

  describe('tryAdmit', () => {
    it('counts on the ONE total key and the UTC month, whatever the provider', async () => {
      const attempt = await service.tryAdmit(makeInput(), RATE, await policyOf(), NOW);

      expect(counters.tryConsume).toHaveBeenCalledWith(
        { userId: 'user-1', provider: '*', periodKey: '2026-10' },
        2,
        expect.any(BigInt),
        null,
        true,
      );
      expect(attempt).toMatchObject({
        status: 'ADMITTED',
        admission: { counter: { userId: 'user-1', provider: '*', periodKey: '2026-10' } },
      });
    });

    it('a Thread call under a money meter takes NO request slot: one Thread cannot use up the month (D-L2-04)', async () => {
      plans.findEffectiveForUser.mockResolvedValue(
        makePlan({ creditConnectorFreeBudgetMicroUsd: 250_000n }),
      );
      const policy = await policyOf();

      const attempt = await service.tryAdmit(
        makeInput({ surface: PaygSurface.THREADS }),
        RATE,
        policy,
        NOW,
      );

      expect(counters.tryConsume).toHaveBeenCalledWith(
        expect.anything(),
        expect.any(Number),
        expect.any(BigInt),
        250_000n,
        false,
      );
      expect(attempt).toMatchObject({ status: 'ADMITTED', admission: { countsSlot: false } });
    });

    it('a Thread call with NO money meter is count-waived too: a count-only Free plan must finish its one Thread', async () => {
      await service.tryAdmit(
        makeInput({ surface: PaygSurface.THREADS }),
        RATE,
        await policyOf(),
        NOW,
      );

      expect(counters.tryConsume).toHaveBeenCalledWith(
        expect.anything(),
        2_147_483_647,
        expect.any(BigInt),
        null,
        false,
      );
    });

    it('clamps the output so the worst case stays inside the per-request ceiling', async () => {
      const attempt = await service.tryAdmit(makeInput(), RATE, await policyOf(), NOW);

      // $0.15 ceiling minus a $0.001 prompt, at $10 per million output tokens.
      expect(attempt).toMatchObject({
        status: 'ADMITTED',
        admission: { maxOutputTokens: 14_900, clamped: true },
      });
    });

    it('does not report a clamp when the request already fits', async () => {
      const attempt = await service.tryAdmit(
        makeInput({ requestedMaxOutputTokens: 500 }),
        RATE,
        await policyOf(),
        NOW,
      );
      expect(attempt).toMatchObject({
        status: 'ADMITTED',
        admission: { maxOutputTokens: 500, clamped: false },
      });
    });

    it('with no rate (metering off) only counts: the requested ceiling is kept, no clamp', async () => {
      const attempt = await service.tryAdmit(makeInput(), null, await policyOf(), NOW);
      expect(attempt).toMatchObject({
        status: 'ADMITTED',
        admission: { maxOutputTokens: 30_512, clamped: false, worstCaseCostMicroUsd: 0n },
      });
      expect(counters.tryConsume).toHaveBeenCalledTimes(1);
    });

    it.each([PaygSurface.IMAGE, PaygSurface.VIDEO, PaygSurface.TRANSCRIPTION, PaygSurface.TTS])(
      'is INELIGIBLE for the per-unit surface %s and never touches the counter',
      async (surface) => {
        await expect(
          service.tryAdmit(makeInput({ surface }), RATE, await policyOf(), NOW),
        ).resolves.toEqual({ status: 'INELIGIBLE' });
        expect(counters.tryConsume).not.toHaveBeenCalled();
      },
    );

    it('is INELIGIBLE for a unit-carrying call mislabelled as chat', async () => {
      await expect(
        service.tryAdmit(makeInput({ videoSeconds: 8 }), RATE, await policyOf(), NOW),
      ).resolves.toEqual({ status: 'INELIGIBLE' });
      expect(counters.tryConsume).not.toHaveBeenCalled();
    });

    it('admits with the INT4 stand-in limit when the plan is unlimited (null)', async () => {
      plans.findEffectiveForUser.mockResolvedValue(
        makePlan({ creditConnectorFreeRequestsPerMonth: null }),
      );
      await service.tryAdmit(makeInput(), RATE, await policyOf(), NOW);
      expect(counters.tryConsume).toHaveBeenCalledWith(
        expect.anything(),
        2_147_483_647,
        expect.any(BigInt),
        null,
        true,
      );
    });

    it('says PROMPT_TOO_LARGE when the per-request ceiling cannot pay, without burning a slot', async () => {
      // 2M prompt tokens is $2.00, far above the $0.15 ceiling.
      await expect(
        service.tryAdmit(makeInput({ promptTokens: 2_000_000 }), RATE, await policyOf(), NOW),
      ).resolves.toEqual({ status: 'PROMPT_TOO_LARGE' });
      expect(counters.tryConsume).not.toHaveBeenCalled();
    });

    it('says SPENT, with the plan limit, when the counter refuses', async () => {
      counters.tryConsume.mockResolvedValue(false);
      await expect(service.tryAdmit(makeInput(), RATE, await policyOf(), NOW)).resolves.toEqual({
        status: 'SPENT',
        limit: 2,
      });
    });

    it('is one total across providers and a fresh total each UTC month', async () => {
      const policy = await policyOf();
      await service.tryAdmit(
        makeInput({ provider: 'GROK' }),
        RATE,
        policy,
        new Date('2026-10-31T23:59:59Z'),
      );
      await service.tryAdmit(
        makeInput({ provider: 'OPENAI' }),
        RATE,
        policy,
        new Date('2026-11-01T00:00:00Z'),
      );

      expect(counters.tryConsume.mock.calls.map(([key]) => key)).toEqual([
        { userId: 'user-1', provider: '*', periodKey: '2026-10' },
        { userId: 'user-1', provider: '*', periodKey: '2026-11' },
      ]);
    });

    describe.each([5, 15])('a plan that gives %i requests (atomic counter)', (limit) => {
      let used: number;

      beforeEach(() => {
        used = 0;
        plans.findEffectiveForUser.mockResolvedValue(
          makePlan({ creditConnectorFreeRequestsPerMonth: limit }),
        );
        // Same contract as the guarded upsert: take a slot only while below the limit.
        counters.tryConsume.mockImplementation(async (_key: unknown, max: number) => {
          if (used >= max) {
            return false;
          }
          used += 1;
          return true;
        });
        counters.giveBack.mockImplementation(async () => {
          used = Math.max(0, used - 1);
        });
      });

      it('admits exactly N requests and refuses N+1 across providers', async () => {
        const policy = await policyOf();
        const providers = ['ANTHROPIC', 'OPENAI', 'GROK'];
        const statuses: string[] = [];
        for (let i = 0; i < limit + 3; i += 1) {
          const attempt = await service.tryAdmit(
            makeInput({ provider: providers[i % providers.length] ?? 'GROK' }),
            RATE,
            policy,
            NOW,
          );
          statuses.push(attempt.status);
        }
        expect(statuses.slice(0, limit).every((status) => status === 'ADMITTED')).toBe(true);
        expect(statuses.slice(limit)).toEqual(['SPENT', 'SPENT', 'SPENT']);
      });

      it('a parallel burst of 3N admits exactly N', async () => {
        const policy = await policyOf();
        const attempts = await Promise.all(
          Array.from({ length: limit * 3 }, () => service.tryAdmit(makeInput(), RATE, policy, NOW)),
        );
        expect(attempts.filter((attempt) => attempt.status === 'ADMITTED')).toHaveLength(limit);
      });

      it('a slot given back (failed call) can be taken again', async () => {
        const policy = await policyOf();
        for (let i = 0; i < limit; i += 1) {
          await service.tryAdmit(makeInput(), RATE, policy, NOW);
        }
        await expect(service.tryAdmit(makeInput(), RATE, policy, NOW)).resolves.toMatchObject({
          status: 'SPENT',
        });
        await service.giveBack({ userId: 'user-1', provider: 'OPENAI', periodKey: '2026-10' }, 0n);
        await expect(service.tryAdmit(makeInput(), RATE, policy, NOW)).resolves.toMatchObject({
          status: 'ADMITTED',
        });
      });
    });
  });

  describe('the free-turn ceiling is the setting auth.freeTurnCeilingMicroUsd (ADR-296)', () => {
    const CEILING_KEY = 'auth.freeTurnCeilingMicroUsd';

    const serviceWith = (
      settings: ReturnType<typeof createSettingsReader>,
    ): CreditFreeAllowanceService =>
      new CreditFreeAllowanceService(
        plans as unknown as PlansRepository,
        counters as unknown as CreditFreeAllowanceRepository,
        settings,
      );

    it('with no stored row the ceiling is the old constant, $0.15, when the plan states none', async () => {
      plans.findEffectiveForUser.mockResolvedValue(
        makePlan({ monthlyProviderCostCeilingMicroUsd: null }),
      );
      await expect(policyOf()).resolves.toMatchObject({ requestCeilingMicroUsd: 150_000n });
    });

    it('a stored value replaces it, converted to BigInt, and still loses to planCeiling / limit', async () => {
      const settings = createSettingsReader(async () => [storedRow(CEILING_KEY, '40000')]);
      await settings.refresh();
      const ceilingService = serviceWith(settings);

      plans.findEffectiveForUser.mockResolvedValue(
        makePlan({ monthlyProviderCostCeilingMicroUsd: null }),
      );
      await expect(ceilingService.resolvePolicy('user-1')).resolves.toMatchObject({
        requestCeilingMicroUsd: 40_000n,
      });
      // plan ceiling 300,000 / 2 = 150,000 is above 40,000, so the setting wins; a smaller share would win over it.
      plans.findEffectiveForUser.mockResolvedValue(makePlan());
      await expect(ceilingService.resolvePolicy('user-1')).resolves.toMatchObject({
        requestCeilingMicroUsd: 40_000n,
      });
      plans.findEffectiveForUser.mockResolvedValue(
        makePlan({ monthlyProviderCostCeilingMicroUsd: 60_000n }),
      );
      await expect(ceilingService.resolvePolicy('user-1')).resolves.toMatchObject({
        requestCeilingMicroUsd: 30_000n,
      });
    });

    it('reads the cached reader on every resolution, so a change applies to the next admit', async () => {
      let stored = '150000';
      const settings = createSettingsReader(async () => [storedRow(CEILING_KEY, stored)]);
      await settings.refresh();
      const ceilingService = serviceWith(settings);
      plans.findEffectiveForUser.mockResolvedValue(
        makePlan({ monthlyProviderCostCeilingMicroUsd: null }),
      );
      expect((await ceilingService.resolvePolicy('user-1'))?.requestCeilingMicroUsd).toBe(150_000n);

      stored = '90000';
      await settings.invalidate([CEILING_KEY]);

      expect((await ceilingService.resolvePolicy('user-1'))?.requestCeilingMicroUsd).toBe(90_000n);
    });

    it('fails closed before the registry has ever loaded: the admit throws, nothing is guessed', async () => {
      const settings = createSettingsReader(async () => {
        throw new Error('database down');
      });
      const ceilingService = serviceWith(settings);

      await expect(ceilingService.resolvePolicy('user-1')).rejects.toMatchObject({
        name: 'SettingsError',
      });
      expect(counters.tryConsume).not.toHaveBeenCalled();
    });

    it('a hold already taken settles and releases on the amount stored on its row, whatever the setting says now', async () => {
      let stored = '150000';
      const settings = createSettingsReader(async () => [storedRow(CEILING_KEY, stored)]);
      await settings.refresh();
      const ceilingService = serviceWith(settings);
      plans.findEffectiveForUser.mockResolvedValue(
        makePlan({ monthlyProviderCostCeilingMicroUsd: null }),
      );
      const admitted = await ceilingService.tryAdmit(
        makeInput(),
        RATE,
        (await ceilingService.resolvePolicy('user-1'))!,
        NOW,
      );
      if (admitted.status !== 'ADMITTED') {
        throw new Error('expected the request to be admitted');
      }
      const held = admitted.admission.worstCaseCostMicroUsd;
      expect(held).toBeGreaterThan(0n);

      // An administrator drops the ceiling to the minimum after the hold was taken.
      stored = '10000';
      await settings.invalidate([CEILING_KEY]);
      expect(settings.get(CEILING_KEY)).toBe(10_000);
      const readsBefore = vi.spyOn(settings, 'get');

      await ceilingService.settleSpend(admitted.admission.counter, held, held - 1_000n);
      await ceilingService.giveBack(
        admitted.admission.counter,
        held,
        admitted.admission.countsSlot,
      );

      expect(counters.adjustSpend).toHaveBeenCalledWith(
        { userId: 'user-1', provider: '*', periodKey: '2026-10' },
        -1_000n,
      );
      expect(counters.giveBack).toHaveBeenCalledWith(
        { userId: 'user-1', provider: '*', periodKey: '2026-10' },
        held,
        true,
      );
      // Settle and release never consult the setting at all: the row's own amounts are the truth.
      expect(readsBefore).not.toHaveBeenCalled();
    });
  });

  describe('giveBack', () => {
    it('returns the slot to the total counter whatever provider the call used', async () => {
      await service.giveBack({ userId: 'user-1', provider: 'grok', periodKey: '2026-10' }, 30_000n);

      expect(counters.giveBack).toHaveBeenCalledWith(
        { userId: 'user-1', provider: '*', periodKey: '2026-10' },
        30_000n,
        true,
      );
    });
  });

  describe('getView', () => {
    it('reports one total with remaining and the next UTC month start', async () => {
      counters.findTotals.mockResolvedValue({ usedCount: 1, spentMicroUsd: 0n });

      await expect(service.getView('user-1', NOW, true)).resolves.toEqual({
        limit: 2,
        used: 1,
        remaining: 1,
        resetsAt: '2026-11-01T00:00:00.000Z',
        meterUsedPercent: null,
      });
      expect(counters.findTotals).toHaveBeenCalledWith('user-1', '2026-10');
    });

    it('is null when the plan gives none', async () => {
      plans.findEffectiveForUser.mockResolvedValue(
        makePlan({ creditConnectorFreeRequestsPerMonth: 0 }),
      );
      await expect(service.getView('user-1', NOW, true)).resolves.toBeNull();
      expect(counters.findTotals).not.toHaveBeenCalled();
    });

    it('reports a null limit and null remaining for an unlimited plan while metering is on', async () => {
      plans.findEffectiveForUser.mockResolvedValue(
        makePlan({ creditConnectorFreeRequestsPerMonth: null }),
      );
      await expect(service.getView('user-1', NOW, true)).resolves.toMatchObject({
        limit: null,
        remaining: null,
      });
    });

    it('with metering off shows a capped allowance (still enforced) but not an unlimited one', async () => {
      await expect(service.getView('user-1', NOW, false)).resolves.toMatchObject({ limit: 2 });
      plans.findEffectiveForUser.mockResolvedValue(
        makePlan({ creditConnectorFreeRequestsPerMonth: null }),
      );
      await expect(service.getView('user-1', NOW, false)).resolves.toBeNull();
    });
  });

  describe('the money meter and the price limit (ADR-162)', () => {
    const metered = (overrides: Record<string, unknown> = {}) =>
      makePlan({
        creditConnectorFreeRequestsPerMonth: 10,
        creditConnectorFreeBudgetMicroUsd: 250_000n,
        creditConnectorFreeMaxModelOutputMicroUsd: 5_000_000n,
        ...overrides,
      });

    beforeEach(() => {
      plans.findEffectiveForUser.mockResolvedValue(metered());
    });

    it('resolves the meter and the limit into the policy', async () => {
      await expect(service.resolvePolicy('user-1')).resolves.toMatchObject({
        budgetMicroUsd: 250_000n,
        maxModelOutputMicroUsd: 5_000_000n,
      });
    });

    it('does not cover a model whose output price is above the limit, and takes no slot', async () => {
      // RATE is $10 per million output tokens, above the $5 limit.
      const attempt = await service.tryAdmit(makeInput(), RATE, await policyOf(), NOW);

      expect(attempt).toEqual({ status: 'MODEL_NOT_COVERED' });
      expect(counters.tryConsume).not.toHaveBeenCalled();
    });

    it('covers a cheaper model and holds its worst-case cost against the meter', async () => {
      const cheap: PaygRateSnapshot = {
        ...RATE,
        rates: {
          ...RATE.rates,
          outputPerMillionMicroUsd: 400_000,
          inputPerMillionMicroUsd: 100_000,
        },
      };

      const attempt = await service.tryAdmit(makeInput(), cheap, await policyOf(), NOW);

      expect(attempt.status).toBe('ADMITTED');
      const hold = counters.tryConsume.mock.calls[0]?.[2] as bigint;
      expect(hold).toBeGreaterThan(0n);
      expect(hold).toBeLessThanOrEqual(25_000n);
      expect(counters.tryConsume.mock.calls[0]?.[3]).toBe(250_000n);
    });

    it('is spent once the month has used its whole budget, before any slot is taken', async () => {
      counters.findTotals.mockResolvedValue({ usedCount: 3, spentMicroUsd: 250_000n });
      const cheap: PaygRateSnapshot = {
        ...RATE,
        rates: { ...RATE.rates, outputPerMillionMicroUsd: 400_000 },
      };

      const attempt = await service.tryAdmit(makeInput(), cheap, await policyOf(), NOW);

      expect(attempt).toMatchObject({ status: 'SPENT' });
      expect(counters.tryConsume).not.toHaveBeenCalled();
    });

    it('clamps a request to what is left of the month, so the last request still fits', async () => {
      counters.findTotals.mockResolvedValue({ usedCount: 9, spentMicroUsd: 240_000n });
      const cheap: PaygRateSnapshot = {
        ...RATE,
        rates: {
          ...RATE.rates,
          outputPerMillionMicroUsd: 400_000,
          inputPerMillionMicroUsd: 100_000,
        },
      };

      const attempt = await service.tryAdmit(makeInput(), cheap, await policyOf(), NOW);

      expect(attempt.status).toBe('ADMITTED');
      const hold = counters.tryConsume.mock.calls[0]?.[2] as bigint;
      expect(hold).toBeLessThanOrEqual(10_000n);
    });

    it('with no meter and no limit behaves exactly as before', async () => {
      plans.findEffectiveForUser.mockResolvedValue(
        makePlan({ creditConnectorFreeRequestsPerMonth: 2 }),
      );
      const attempt = await service.tryAdmit(makeInput(), RATE, await policyOf(), NOW);

      expect(attempt.status).toBe('ADMITTED');
      expect(counters.findTotals).not.toHaveBeenCalled();
      expect(counters.tryConsume.mock.calls[0]?.[3]).toBeNull();
    });

    it('the unmetered path (no price) is only counted, never refused for the model', async () => {
      const attempt = await service.tryAdmit(makeInput(), null, await policyOf(), NOW);

      expect(attempt.status).toBe('ADMITTED');
      expect(counters.tryConsume.mock.calls[0]?.[2]).toBe(0n);
    });

    it('settles a finished call to what it really cost', async () => {
      await service.settleSpend(
        { userId: 'user-1', provider: 'grok', periodKey: '2026-10' },
        30_000n,
        4_000n,
      );

      expect(counters.adjustSpend).toHaveBeenCalledWith(
        { userId: 'user-1', provider: '*', periodKey: '2026-10' },
        -26_000n,
      );
    });

    it('does nothing when the call cost exactly what it held', async () => {
      await service.settleSpend(
        { userId: 'user-1', provider: 'grok', periodKey: '2026-10' },
        5n,
        5n,
      );
      expect(counters.adjustSpend).not.toHaveBeenCalled();
    });

    describe('a Free user starting their one Thread (D4)', () => {
      const CHEAP: PaygRateSnapshot = {
        ...RATE,
        rates: {
          ...RATE.rates,
          outputPerMillionMicroUsd: 400_000,
          inputPerMillionMicroUsd: 100_000,
        },
      };
      const threads = (overrides: Partial<CreditReserveInput> = {}) =>
        makeInput({ surface: PaygSurface.THREADS, requestedMaxOutputTokens: 4096, ...overrides });

      it('admits a Threads call on the allowance instead of leaving it to an empty wallet', async () => {
        const attempt = await service.tryAdmit(threads(), CHEAP, await policyOf(), NOW);
        expect(attempt.status).toBe('ADMITTED');
      });

      it('is not stopped by the monthly request count: a Thread makes many calls for one action', async () => {
        await service.tryAdmit(threads(), CHEAP, await policyOf(), NOW);
        expect(counters.tryConsume.mock.calls[0]?.[1]).toBe(2_147_483_647);
      });

      it('still holds every Threads call to the money meter', async () => {
        await service.tryAdmit(threads(), CHEAP, await policyOf(), NOW);
        expect(counters.tryConsume.mock.calls[0]?.[3]).toBe(250_000n);
        expect(counters.tryConsume.mock.calls[0]?.[2] as bigint).toBeGreaterThan(0n);
      });

      it('stops a Thread when the month meter is spent, whatever the count says', async () => {
        counters.findTotals.mockResolvedValue({ usedCount: 0, spentMicroUsd: 250_000n });
        const attempt = await service.tryAdmit(threads(), CHEAP, await policyOf(), NOW);
        expect(attempt).toMatchObject({ status: 'SPENT' });
        expect(counters.tryConsume).not.toHaveBeenCalled();
      });

      it('still applies the price limit: a dear model is not covered for a Thread either', async () => {
        const attempt = await service.tryAdmit(threads(), RATE, await policyOf(), NOW);
        expect(attempt).toEqual({ status: 'MODEL_NOT_COVERED' });
        expect(counters.tryConsume).not.toHaveBeenCalled();
      });

      it('keeps the request count for every other surface', async () => {
        await service.tryAdmit(makeInput(), CHEAP, await policyOf(), NOW);
        expect(counters.tryConsume.mock.calls[0]?.[1]).toBe(10);
      });

      // Every plausible Free plan shape. Production's Free plan had no meter and a lower count, and
      // the first Thread died at the call that reached the count (PAYG_FREE_ALLOWANCE_EXHAUSTED).
      const SHAPES: ReadonlyArray<{
        name: string;
        plan: Record<string, unknown>;
        budget: bigint | null;
      }> = [
        { name: 'count 10 + meter + price limit (the seed)', plan: {}, budget: 250_000n },
        {
          name: 'count 5, no meter, no price limit',
          plan: {
            creditConnectorFreeRequestsPerMonth: 5,
            creditConnectorFreeBudgetMicroUsd: null,
            creditConnectorFreeMaxModelOutputMicroUsd: null,
          },
          budget: null,
        },
        {
          name: 'count 2, no meter (the ADR-142 migration default)',
          plan: {
            creditConnectorFreeRequestsPerMonth: 2,
            creditConnectorFreeBudgetMicroUsd: null,
            creditConnectorFreeMaxModelOutputMicroUsd: null,
          },
          budget: null,
        },
        {
          name: 'count 1, no meter, price limit',
          plan: { creditConnectorFreeRequestsPerMonth: 1, creditConnectorFreeBudgetMicroUsd: null },
          budget: null,
        },
        {
          name: 'count 5 + meter, no price limit',
          plan: {
            creditConnectorFreeRequestsPerMonth: 5,
            creditConnectorFreeMaxModelOutputMicroUsd: null,
          },
          budget: 250_000n,
        },
      ];

      it.each(SHAPES)(
        'a whole Thread (30 calls) is admitted without taking a request slot: $name',
        async ({ plan, budget }) => {
          plans.findEffectiveForUser.mockResolvedValue(metered(plan));
          const policy = await policyOf();
          for (let call = 0; call < 30; call += 1) {
            const attempt = await service.tryAdmit(threads(), CHEAP, policy, NOW);
            expect(attempt).toMatchObject({ status: 'ADMITTED', admission: { countsSlot: false } });
          }
          for (const [, limit, , passedBudget, countsSlot] of counters.tryConsume.mock.calls) {
            expect(limit).toBe(2_147_483_647);
            expect(passedBudget).toBe(budget);
            expect(countsSlot).toBe(false);
          }
        },
      );

      it.each(SHAPES)(
        'a chat on the same plan is still held to the count: $name',
        async ({ plan }) => {
          plans.findEffectiveForUser.mockResolvedValue(metered(plan));
          const policy = await policyOf();
          await service.tryAdmit(makeInput(), CHEAP, policy, NOW);
          expect(counters.tryConsume.mock.calls[0]?.[1]).toBe(policy.limit);
          expect(counters.tryConsume.mock.calls[0]?.[4]).toBe(true);
        },
      );

      it('gives the slot and the hold back like any allowance call when the Thread call fails', async () => {
        const counter = { userId: 'user-1', provider: '*', periodKey: '2026-10' };
        await service.giveBack(counter, 12_000n);
        expect(counters.giveBack).toHaveBeenCalledWith(counter, 12_000n, true);
      });

      it('gives only the hold back for a Thread call that took no slot', async () => {
        const counter = { userId: 'user-1', provider: '*', periodKey: '2026-10' };
        await service.giveBack(counter, 12_000n, false);
        expect(counters.giveBack).toHaveBeenCalledWith(counter, 12_000n, false);
      });

      it('settles the meter to what a Thread call really cost', async () => {
        const counter = { userId: 'user-1', provider: '*', periodKey: '2026-10' };
        await service.settleSpend(counter, 12_000n, 3_000n);
        expect(counters.adjustSpend).toHaveBeenCalledWith(counter, -9_000n);
      });

      it('a parallel burst of Thread calls is bounded by the meter the counter enforces', async () => {
        let spent = 0n;
        counters.tryConsume.mockImplementation(
          (_key: unknown, _limit: number, hold: bigint, budget: bigint | null) => {
            if (budget !== null && spent + hold > budget) return Promise.resolve(false);
            spent += hold;
            return Promise.resolve(true);
          },
        );
        const policy = await policyOf();

        const attempts = await Promise.all(
          Array.from({ length: 12 }, () => service.tryAdmit(threads(), CHEAP, policy, NOW)),
        );

        const admitted = attempts.filter((attempt) => attempt.status === 'ADMITTED').length;
        expect(admitted).toBeGreaterThan(0);
        expect(spent).toBeLessThanOrEqual(250_000n);
      });
    });

    it('reports how much of the meter is used as a percentage, never a price', async () => {
      counters.findTotals.mockResolvedValue({ usedCount: 4, spentMicroUsd: 125_000n });

      const view = await service.getView('user-1', NOW, true);

      expect(view).toMatchObject({ used: 4, remaining: 6, meterUsedPercent: 50 });
      expect(JSON.stringify(view)).not.toContain('125000');
    });
  });
});
