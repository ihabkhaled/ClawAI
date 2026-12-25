import { vi } from 'vitest';
import { httpRequest } from '@claw/shared-utilities';

import { AppConfig } from '../../../app/config/app.config';
import { BillingException } from '../../../common/errors';
import type { RedisService } from '../../../infrastructure/redis/redis.service';
import {
  createDefaultSettingsReader,
  createLoadedSettingsReader,
  createSettingsReader,
  storedRow,
} from '../../tunable-settings/__tests__/support/settings-reader.helper';
import { PlanCatalogClient } from '../plan-catalog.client';

vi.mock('@claw/shared-utilities', async () => ({
  ...(await vi.importActual('@claw/shared-utilities')),
  httpRequest: vi.fn(),
}));

const CATALOG_PLAN = {
  id: 'plan-pro',
  slug: 'pro',
  name: 'Pro',
  description: null,
  displayOrder: 1,
  isDefault: false,
  dailyTokenQuota: null,
  weeklyTokenQuota: null,
  monthlyTokenQuota: null,
  maxChatsPerDay: null,
  maxMessagesPerDay: null,
  maxWorkspaceConnections: null,
  maxContextPacks: null,
  maxMemoryItems: null,
  featureGates: Object.fromEntries(
    [
      'CompareMode',
      'JudgeMode',
      'ResearchMode',
      'CriticReview',
      'Workspaces',
      'Memory',
      'ContextPacks',
      'ConsensusMode',
      'EscalationChain',
      'RepairLab',
      'TaskDecomposer',
      'BestOfN',
      'Verifier',
      'PipelineLab',
      'CostEnsemble',
      'RolePack',
    ].map((gate) => [`allow${gate}`, false]),
  ),
  features: [],
};

function buildRedis(): RedisService {
  return {
    get: vi.fn().mockResolvedValue(null),
    set: vi.fn().mockResolvedValue(undefined),
  } as unknown as RedisService;
}

describe('PlanCatalogClient', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(AppConfig, 'get').mockReturnValue({
      AUTH_SERVICE_URL: 'https://auth.internal',
      INTER_SERVICE_AUTH_TOKEN: 'service-token-for-tests',
    } as ReturnType<typeof AppConfig.get>);
    vi.mocked(httpRequest).mockResolvedValue({ ok: true, status: 200, data: [] } as never);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('waits 5 seconds for auth-service by default, the old constant', async () => {
    const client = new PlanCatalogClient(buildRedis(), createDefaultSettingsReader());

    await client.listCatalog();

    expect(httpRequest).toHaveBeenCalledWith(expect.objectContaining({ timeoutMs: 5_000 }));
  });

  it('waits for the timeout an admin stored', async () => {
    const settings = await createLoadedSettingsReader(async () => [
      storedRow('payment.planCatalogTimeoutMs', '12000'),
    ]);
    const client = new PlanCatalogClient(buildRedis(), settings);

    await client.listCatalog();

    expect(httpRequest).toHaveBeenCalledWith(expect.objectContaining({ timeoutMs: 12_000 }));
  });

  it('keeps 5 seconds when the stored timeout is out of range, never a clamped value', async () => {
    const settings = await createLoadedSettingsReader(async () => [
      storedRow('payment.planCatalogTimeoutMs', '900000'),
    ]);
    const client = new PlanCatalogClient(buildRedis(), settings);

    await client.listCatalog();

    expect(httpRequest).toHaveBeenCalledWith(expect.objectContaining({ timeoutMs: 5_000 }));
  });

  it('shows a buyer the prices they keep, over the catalogue on sale', async () => {
    const price = (id: string, billingInterval: string, amountMinor: number) => ({
      id,
      planId: 'plan-pro',
      billingInterval,
      currency: 'USD',
      amountMinor,
      version: 1,
      isActive: true,
    });
    const redis = buildRedis();
    vi.mocked(redis.get).mockResolvedValue(
      JSON.stringify([
        {
          ...CATALOG_PLAN,
          prices: [price('new-m', 'MONTHLY', 700), price('new-y', 'YEARLY', 7000)],
        },
      ]),
    );
    vi.mocked(httpRequest).mockResolvedValue({
      ok: true,
      status: 200,
      data: [price('old-m', 'MONTHLY', 500)],
    } as never);
    const client = new PlanCatalogClient(redis, createDefaultSettingsReader());

    const [plan] = await client.listCatalogFor('user-1');

    expect(plan?.prices.map((entry) => entry.amountMinor)).toEqual([500, 7000]);
    expect(httpRequest).toHaveBeenCalledWith(
      expect.objectContaining({
        url: 'https://auth.internal/api/v1/internal/plans/buyer-prices?buyerUserId=user-1',
      }),
    );
  });

  it('turns a failed read into a clean checkout failure', async () => {
    vi.mocked(httpRequest).mockRejectedValue(new Error('timeout'));
    const client = new PlanCatalogClient(buildRedis(), createDefaultSettingsReader());

    await expect(client.listCatalog()).rejects.toBeInstanceOf(BillingException);
  });

  describe('display list cache lifetime (payment.planCatalogCacheTtlMs)', () => {
    const redisSetSeconds = (redis: RedisService): number =>
      vi.mocked(redis.set).mock.calls[0]?.[2] as number;

    it('caches the plan catalog and the credit packages for 60 seconds by default, the old constant', async () => {
      const redis = buildRedis();
      const client = new PlanCatalogClient(redis, createDefaultSettingsReader());

      await client.listCatalog();
      expect(redisSetSeconds(redis)).toBe(60);

      const packages = buildRedis();
      await new PlanCatalogClient(packages, createDefaultSettingsReader()).listCreditPackages();
      expect(redisSetSeconds(packages)).toBe(60);
    });

    it('caches both lists for the lifetime an admin stored', async () => {
      const settings = await createLoadedSettingsReader(async () => [
        storedRow('payment.planCatalogCacheTtlMs', '150000'),
      ]);
      const catalog = buildRedis();
      const packages = buildRedis();

      await new PlanCatalogClient(catalog, settings).listCatalog();
      await new PlanCatalogClient(packages, settings).listCreditPackages();

      expect(redisSetSeconds(catalog)).toBe(150);
      expect(redisSetSeconds(packages)).toBe(150);
    });

    it('keeps 60 seconds when the stored lifetime is out of range, never a clamped value', async () => {
      const settings = await createLoadedSettingsReader(async () => [
        storedRow('payment.planCatalogCacheTtlMs', '1000'),
      ]);
      const redis = buildRedis();

      await new PlanCatalogClient(redis, settings).listCatalog();

      expect(redisSetSeconds(redis)).toBe(60);
    });

    it('keeps 60 seconds when the registry could never be read', async () => {
      const settings = createSettingsReader(async () => {
        throw new Error('registry down');
      });
      await settings.refresh().catch(() => undefined);
      const redis = buildRedis();

      await new PlanCatalogClient(redis, settings).listCatalog();

      expect(redisSetSeconds(redis)).toBe(60);
    });

    it('never caches the charge path: the active price and active package are read from auth every time', async () => {
      vi.mocked(httpRequest).mockResolvedValue({
        ok: true,
        status: 200,
        data: null,
      } as never);
      const redis = buildRedis();
      const client = new PlanCatalogClient(redis, createDefaultSettingsReader());

      await expect(client.requireActivePrice('plan-1', 'MONTHLY')).rejects.toBeInstanceOf(
        BillingException,
      );
      await expect(client.requireActiveCreditPackage('pkg-1')).rejects.toBeInstanceOf(
        BillingException,
      );

      expect(redis.get).not.toHaveBeenCalled();
      expect(redis.set).not.toHaveBeenCalled();
      expect(httpRequest).toHaveBeenCalledTimes(2);
    });
  });
});
