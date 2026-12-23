import { vi } from 'vitest';
import { type StoredSettingRow } from '@claw/shared-settings';
import { PlanFeatureKey } from '../../../../generated/prisma';
import {
  createLoadedSettingsReader,
  storedRow,
} from '../../../tunable-settings/__tests__/support/settings-reader.helper';
import { FeaturePolicyService } from '../feature-policy.service';

const build = (options: { rule?: unknown; values?: Record<string, number> } = {}) => {
  const planBilling = { findFeatureRule: vi.fn().mockResolvedValue(options.rule ?? null) };
  const usage = {
    reserveWithinLimit: vi.fn().mockResolvedValue({ held: true, record: { id: 'r1' } }),
    releaseReservedBefore: vi.fn().mockResolvedValue(0),
    countReleasedSince: vi.fn().mockResolvedValue(0),
    findByRequest: vi.fn().mockResolvedValue(null),
  };
  const reader = {
    get: (definition: { key: string; default: number }): number =>
      options.values?.[definition.key] ?? definition.default,
  };
  return {
    usage,
    service: new FeaturePolicyService(planBilling as never, usage as never, reader as never),
  };
};

const request = { userId: 'u1', planId: 'custom', requestId: 'file:m:0:0', billingPeriodKey: null };

describe('file allowance rules', () => {
  it.each([
    [PlanFeatureKey.FILE_TRANSFORM, 20],
    [PlanFeatureKey.FILE_GENERATION, 15],
  ])('a custom plan with no rule for %s gets the daily default', async (feature, limit) => {
    const { service, usage } = build();

    await expect(service.reserve({ ...request, feature })).resolves.toEqual({
      ok: true,
      reservationId: 'r1',
    });
    expect(usage.reserveWithinLimit).toHaveBeenCalledWith(
      expect.objectContaining({ limit, window: 'DAY' }),
    );
  });

  it('the plan rule wins over the default', async () => {
    const { service, usage } = build({
      rule: { accessMode: 'LIMITED', limit: 500, window: 'DAY' },
    });

    await service.reserve({ ...request, feature: PlanFeatureKey.FILE_TRANSFORM });

    expect(usage.reserveWithinLimit).toHaveBeenCalledWith(expect.objectContaining({ limit: 500 }));
  });

  it('a default of 0 refuses', async () => {
    const { service } = build({ values: { 'auth.fileTransformsPerDayDefault': 0 } });

    await expect(
      service.reserve({ ...request, feature: PlanFeatureKey.FILE_TRANSFORM }),
    ).resolves.toMatchObject({ ok: false, reason: 'FEATURE_DISABLED' });
  });

  it.each([null, 'RESERVED', 'CONSUMED'])(
    'passes on what the requestId already was: %s',
    async (existing) => {
      const { service, usage } = build();
      usage.reserveWithinLimit.mockResolvedValue({ held: true, record: { id: 'r1' }, existing });

      await expect(
        service.reserve({ ...request, feature: PlanFeatureKey.FILE_TRANSFORM }),
      ).resolves.toEqual({ ok: true, reservationId: 'r1', existing });
    },
  );

  it('no plan at all is still refused', async () => {
    const { service } = build();

    await expect(
      service.reserve({ ...request, planId: null, feature: PlanFeatureKey.FILE_TRANSFORM }),
    ).resolves.toMatchObject({ ok: false, reason: 'FEATURE_DISABLED' });
  });

  it('frees holds older than the stale setting before counting', async () => {
    vi.useFakeTimers({ now: new Date('2026-12-22T12:00:00Z') });
    const { service, usage } = build();

    await service.reserve({ ...request, feature: PlanFeatureKey.FILE_TRANSFORM });

    expect(usage.releaseReservedBefore).toHaveBeenCalledWith({
      userId: 'u1',
      feature: PlanFeatureKey.FILE_TRANSFORM,
      reservedBefore: new Date('2026-12-22T11:00:00Z'),
    });
    vi.useRealTimers();
  });

  it('never frees holds of another feature', async () => {
    const { service, usage } = build({
      rule: { accessMode: 'ENABLED', limit: null, window: 'DAY' },
    });

    await service.reserve({ ...request, feature: PlanFeatureKey.PLUGIN_CALLS });

    expect(usage.releaseReservedBefore).not.toHaveBeenCalled();
  });

  describe('the cap on failed files per hour', () => {
    const file = { ...request, feature: PlanFeatureKey.FILE_TRANSFORM };

    it('refuses the next file at the cap, names the hour, and holds nothing', async () => {
      vi.useFakeTimers({ now: new Date('2026-12-22T12:00:00Z') });
      const { service, usage } = build({ values: { 'auth.fileFailuresPerHour': 3 } });
      usage.countReleasedSince.mockResolvedValue(3);

      await expect(service.reserve(file)).resolves.toEqual({
        ok: false,
        reason: 'FEATURE_TRIAL_EXHAUSTED',
        used: 3,
        limit: 3,
        window: 'HOUR',
      });
      expect(usage.reserveWithinLimit).not.toHaveBeenCalled();
      expect(usage.countReleasedSince).toHaveBeenCalledWith({
        userId: 'u1',
        features: [PlanFeatureKey.FILE_GENERATION, PlanFeatureKey.FILE_TRANSFORM],
        since: new Date('2026-12-22T11:00:00Z'),
      });
      vi.useRealTimers();
    });

    it('lets a file through below the cap', async () => {
      const { service, usage } = build({ values: { 'auth.fileFailuresPerHour': 3 } });
      usage.countReleasedSince.mockResolvedValue(2);

      await expect(service.reserve(file)).resolves.toMatchObject({ ok: true });
    });

    it.each([
      ['RESERVED', true],
      ['CONSUMED', true],
      ['RELEASED', false],
    ])('at the cap, a repeat of a %s run is answered as before: %s', async (state, ok) => {
      const { service, usage } = build({ values: { 'auth.fileFailuresPerHour': 1 } });
      usage.countReleasedSince.mockResolvedValue(1);
      usage.findByRequest.mockResolvedValue({ state });

      await expect(service.reserve(file)).resolves.toMatchObject({ ok });
    });

    it('never counts another feature', async () => {
      const { service, usage } = build({
        rule: { accessMode: 'ENABLED', limit: null, window: 'DAY' },
      });

      await service.reserve({ ...request, feature: PlanFeatureKey.PLUGIN_CALLS });

      expect(usage.countReleasedSince).not.toHaveBeenCalled();
    });
  });

  it('reads the admin value through the registry, and the default when nothing is stored', async () => {
    const limitWith = async (rows: StoredSettingRow[]): Promise<number | null> => {
      const usage = {
        reserveWithinLimit: vi.fn().mockResolvedValue({ held: true, record: { id: 'r1' } }),
        releaseReservedBefore: vi.fn().mockResolvedValue(0),
        countReleasedSince: vi.fn().mockResolvedValue(0),
      };
      const service = new FeaturePolicyService(
        { findFeatureRule: vi.fn().mockResolvedValue(null) } as never,
        usage as never,
        await createLoadedSettingsReader(async () => rows),
      );
      await service.reserve({ ...request, feature: PlanFeatureKey.FILE_TRANSFORM });
      return usage.reserveWithinLimit.mock.calls[0]?.[0].limit;
    };

    await expect(limitWith([])).resolves.toBe(20);
    await expect(limitWith([storedRow('auth.fileTransformsPerDayDefault', '7')])).resolves.toBe(7);
  });
});
