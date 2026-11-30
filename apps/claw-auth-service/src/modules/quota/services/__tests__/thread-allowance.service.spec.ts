// The Thread allowance (ADR-242): the ONLY plan numbers that limit Thread generation. A month cap
// and a life-of-the-account cap, both on the plan row, counted over THREAD_GENERATION runs only.
import { vi } from 'vitest';
import { PlanFeatureKey, PlanFeatureWindow } from '../../../../generated/prisma';
import { ThreadAllowanceService } from '../thread-allowance.service';

type Cap = { limit: number; window: PlanFeatureWindow; where: Record<string, unknown> };

const MONTH = '2026-11';

function build(
  limits: { month: number | null; life: number | null },
  counts = { month: 0, life: 0 },
) {
  const plan = {
    id: 'plan-1',
    maxThreadGenerationsPerMonth: limits.month,
    maxThreadGenerationsLifetime: limits.life,
  };
  const used = (where: Record<string, unknown>): number =>
    'periodKey' in where ? counts.month : counts.life;
  const usage = {
    reserveWithinCaps: vi.fn((_params: unknown, caps: Cap[]) => {
      const full = caps.find((cap) => used(cap.where) >= cap.limit);
      return Promise.resolve(
        full
          ? { held: false, used: used(full.where), cap: full }
          : { held: true, record: { id: 'hold-1' } },
      );
    }),
    countWhere: vi.fn((where: Record<string, unknown>) => Promise.resolve(used(where))),
  };
  const plans = { findById: vi.fn().mockResolvedValue(plan) };
  const policy = { observe: vi.fn().mockResolvedValue(undefined) };
  const service = new ThreadAllowanceService(plans as never, usage as never, policy as never);
  return { service, usage, plans, policy, plan };
}

const request = { userId: 'u1', planId: 'plan-1', requestId: 'job:THREAD_GENERATION' };

describe('ThreadAllowanceService', () => {
  beforeEach(() => {
    vi.useFakeTimers().setSystemTime(new Date('2026-11-30T12:00:00.000Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe('reserve', () => {
    it('counts the UTC month and nothing else when the plan has only a monthly number', async () => {
      const { service, usage } = build({ month: 5, life: null });

      await expect(service.reserve(request)).resolves.toEqual({
        allowed: true,
        reservationId: 'hold-1',
      });
      expect(usage.reserveWithinCaps).toHaveBeenCalledWith(
        {
          userId: 'u1',
          planId: 'plan-1',
          feature: PlanFeatureKey.THREAD_GENERATION,
          window: PlanFeatureWindow.MONTH,
          periodKey: MONTH,
          requestId: 'job:THREAD_GENERATION',
        },
        [{ limit: 5, window: PlanFeatureWindow.MONTH, where: { periodKey: MONTH } }],
      );
    });

    it('marks the run as a lifetime run and checks the lifetime cap first', async () => {
      const { service, usage } = build({ month: 3, life: 1 });

      await service.reserve(request);

      const [params, caps] = usage.reserveWithinCaps.mock.calls[0] as [{ window: string }, Cap[]];
      expect(params.window).toBe(PlanFeatureWindow.LIFETIME);
      expect(caps).toEqual([
        {
          limit: 1,
          window: PlanFeatureWindow.LIFETIME,
          where: { window: PlanFeatureWindow.LIFETIME, planId: { not: null } },
        },
        { limit: 3, window: PlanFeatureWindow.MONTH, where: { periodKey: MONTH } },
      ]);
    });

    it('reserves with no cap at all when both numbers are unlimited', async () => {
      const { service, usage } = build({ month: null, life: null });

      await service.reserve(request);

      expect(usage.reserveWithinCaps.mock.calls[0]?.[1]).toEqual([]);
    });

    it('names the lifetime cap when it is the one that is full', async () => {
      const { service } = build({ month: null, life: 1 }, { month: 0, life: 1 });

      await expect(service.reserve(request)).resolves.toEqual({
        allowed: false,
        reason: 'FEATURE_TRIAL_EXHAUSTED',
        used: 1,
        limit: 1,
        window: 'LIFETIME',
      });
    });

    it('names the month when that is the one that is full', async () => {
      const { service } = build({ month: 2, life: 10 }, { month: 2, life: 4 });

      await expect(service.reserve(request)).resolves.toMatchObject({
        used: 2,
        limit: 2,
        window: 'MONTH',
      });
    });

    it.each([
      [{ month: 0, life: null }, 'MONTH'],
      [{ month: null, life: 0 }, 'LIFETIME'],
    ])('refuses %j as switched off, without writing', async (limits, window) => {
      const { service, usage } = build(limits);

      await expect(service.reserve(request)).resolves.toEqual({
        allowed: false,
        reason: 'FEATURE_DISABLED',
        used: 0,
        limit: 0,
        window,
      });
      expect(usage.reserveWithinCaps).not.toHaveBeenCalled();
    });

    it('refuses when the plan cannot be found (fail closed)', async () => {
      const { service, plans } = build({ month: null, life: null });
      plans.findById.mockResolvedValue(null);

      await expect(service.reserve(request)).resolves.toMatchObject({
        allowed: false,
        reason: 'FEATURE_DISABLED',
      });
    });

    it('only observes an unmetered caller (administrator)', async () => {
      const { service, policy, usage } = build({ month: 0, life: 0 });

      await expect(service.reserve({ ...request, planId: null })).resolves.toEqual({
        allowed: true,
        reservationId: null,
      });
      expect(policy.observe).toHaveBeenCalledWith({
        userId: 'u1',
        feature: PlanFeatureKey.THREAD_GENERATION,
        requestId: 'job:THREAD_GENERATION',
      });
      expect(usage.reserveWithinCaps).not.toHaveBeenCalled();
    });
  });

  describe('snapshot (the usage page row)', () => {
    const row = (
      limit: number | null,
      used: number,
      remaining: number | null,
      window: string,
      allowed = true,
    ) => ({ feature: 'THREAD_GENERATION', allowed, limit, used, remaining, window });

    it.each([
      [{ month: 5, life: null }, { month: 2, life: 0 }, row(5, 2, 3, 'MONTH')],
      [{ month: null, life: 1 }, { month: 0, life: 0 }, row(1, 0, 1, 'LIFETIME')],
      [{ month: null, life: 1 }, { month: 0, life: 1 }, row(1, 1, 0, 'LIFETIME', false)],
      [{ month: 5, life: 8 }, { month: 1, life: 7 }, row(8, 7, 1, 'LIFETIME')],
      [{ month: 2, life: 8 }, { month: 2, life: 2 }, row(2, 2, 0, 'MONTH', false)],
      [{ month: null, life: null }, { month: 4, life: 0 }, row(null, 4, null, 'MONTH')],
      [{ month: 0, life: null }, { month: 0, life: 0 }, row(0, 0, 0, 'MONTH', false)],
    ])('shows the binding cap for %j with %j used', async (limits, counts, expected) => {
      const { service, plan } = build(limits, counts);

      await expect(service.snapshot('u1', plan)).resolves.toEqual(expected);
    });
  });
});
