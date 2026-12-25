import { type Mock, type Mocked, vi } from 'vitest';
import { Test, type TestingModule } from '@nestjs/testing';
import { RabbitMQService } from '@claw/shared-rabbitmq';
import { CachedSettingsReader } from '@claw/shared-settings';
import { routingSettingsRegistry } from '../../tunable-settings/settings/routing.settings';
import {
  createLoadedSettingsReader,
  createSettingsReader,
  storedRow,
} from '../../tunable-settings/__tests__/support/settings-reader.helper';
import { EventPattern } from '@claw/shared-types';
import { RouterModelRegistryManager } from '../../router-models/managers/router-model-registry.manager';
import { RouterModelRegistryRepository } from '../../router-models/repositories/router-model-registry.repository';
import { ModelCostCatalogService } from '../../router-models/services/model-cost-catalog.service';
import { ModelCostService } from '../../router-models/services/model-cost.service';
import { RouterSyncManager } from '../managers/router-sync.manager';
import { withBatchedMocks } from './batched-registry.fixtures';

// ADR-146: snapshot fetches carry the inter-service token; this spec does not
// stub AppConfig, so the header builder is stubbed instead.
vi.mock('../../../common/utilities/inter-service-auth.utility', () => ({
  buildInterServiceAuthHeader: (): string => 'Service router-sync-spec-token',
}));

const originalFetch = globalThis.fetch;

function mock200(models: unknown[]): Mock {
  return vi.fn().mockResolvedValue({
    ok: true,
    status: 200,
    json: () => Promise.resolve({ models }),
  });
}

function mock404(): Mock {
  return vi.fn().mockResolvedValue({ ok: false, status: 404, json: () => Promise.resolve({}) });
}

describe('RouterSyncManager', () => {
  let manager: RouterSyncManager;
  let registryRepo: Mocked<RouterModelRegistryRepository>;
  let registryManager: Mocked<RouterModelRegistryManager>;
  let rabbitMQ: Mocked<RabbitMQService>;
  let costs: { applyPublishedPrices: Mock };
  let costCatalog: { auditCoverage: Mock };

  async function buildManager(settings: CachedSettingsReader): Promise<RouterSyncManager> {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        RouterSyncManager,
        { provide: RouterModelRegistryRepository, useValue: registryRepo },
        { provide: RouterModelRegistryManager, useValue: registryManager },
        { provide: ModelCostService, useValue: costs },
        { provide: ModelCostCatalogService, useValue: costCatalog },
        { provide: CachedSettingsReader, useValue: settings },
        { provide: RabbitMQService, useValue: rabbitMQ },
      ],
    }).compile();
    return module.get<RouterSyncManager>(RouterSyncManager);
  }

  beforeEach(async () => {
    registryRepo = {
      findByProviderAndModelKey: vi.fn().mockResolvedValue(null),
      upsert: vi.fn().mockResolvedValue({ id: 'r1' }),
    } as unknown as Mocked<RouterModelRegistryRepository>;
    registryManager = {
      getProtectedFieldNames: vi.fn().mockResolvedValue(new Set<string>()),
    } as unknown as Mocked<RouterModelRegistryManager>;
    withBatchedMocks(registryRepo, registryManager);
    costs = { applyPublishedPrices: vi.fn().mockResolvedValue({ applied: true, version: 2 }) };
    costCatalog = { auditCoverage: vi.fn().mockResolvedValue({ unpriced: 0, fallback: 0 }) };
    rabbitMQ = {
      publish: vi.fn(() => Promise.resolve()),
    } as unknown as Mocked<RabbitMQService>;

    manager = await buildManager(await createLoadedSettingsReader());
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it('upserts every upstream model returned by the snapshot endpoints', async () => {
    globalThis.fetch = mock200([
      { provider: 'OPENAI', modelKey: 'gpt-4o', displayName: 'GPT-4o' },
      { provider: 'OPENAI', modelKey: 'gpt-4o-mini', displayName: 'GPT-4o Mini' },
    ]) as unknown as typeof fetch;

    const result = await manager.syncAll();
    expect(result.totals.upsertedCount).toBeGreaterThanOrEqual(2);
    expect(registryRepo.upsert).toHaveBeenCalled();
    expect(result.perProvider.length).toBe(3);
  });

  it('skips only the row that breaks its batch', async () => {
    registryRepo.upsertMany.mockRejectedValueOnce(new Error('bad row'));
    registryRepo.upsert.mockImplementation(async (_provider, modelKey) => {
      if (modelKey === 'bad') throw new Error('bad row');
      return { id: 'r1' } as never;
    });
    globalThis.fetch = mock200([
      { provider: 'OPENAI', modelKey: 'good', displayName: 'Good' },
      { provider: 'OPENAI', modelKey: 'bad', displayName: 'Bad' },
    ]) as unknown as typeof fetch;

    const result = await manager.syncAll();

    expect(result.perProvider[0]).toMatchObject({ upsertedCount: 1, skippedCount: 1 });
  });

  it('treats 404 from an upstream as UPSTREAM_404 (not an error)', async () => {
    globalThis.fetch = mock404() as unknown as typeof fetch;

    const result = await manager.syncAll();
    for (const p of result.perProvider) {
      expect(p.status).toBe('UPSTREAM_404');
      expect(p.upstreamCount).toBe(0);
    }
    expect(result.totals.upsertedCount).toBe(0);
  });

  it('preserves admin overrides during sync (protected fields not overwritten)', async () => {
    registryRepo.findByProviderAndModelKey.mockResolvedValue({
      id: 'r-existing',
      provider: 'OPENAI',
      modelKey: 'gpt-4o',
    } as never);
    registryManager.getProtectedFieldNames.mockResolvedValue(
      new Set<string>(['outputCostPer1M', 'qualityTier']),
    );

    globalThis.fetch = mock200([
      {
        provider: 'OPENAI',
        modelKey: 'gpt-4o',
        displayName: 'GPT-4o (upstream)',
        outputCostPer1M: 999,
        qualityTier: 'D',
      },
    ]) as unknown as typeof fetch;

    await manager.syncAll();
    const call = registryRepo.upsert.mock.calls[0];
    expect(call).toBeDefined();
    const updatePayload = call![3] as Record<string, unknown>;
    expect(updatePayload).not.toHaveProperty('outputCostPer1M');
    expect(updatePayload).not.toHaveProperty('qualityTier');
    expect(updatePayload.displayName).toBe('GPT-4o (upstream)');
  });

  it('publishes ROUTING_MODELS_SYNCED with totals after a sync run', async () => {
    globalThis.fetch = mock200([
      { provider: 'OPENAI', modelKey: 'gpt-4o', displayName: 'GPT-4o' },
    ]) as unknown as typeof fetch;

    await manager.syncAll();
    expect(rabbitMQ.publish).toHaveBeenCalledWith(
      EventPattern.ROUTING_MODELS_SYNCED,
      expect.objectContaining({
        totals: expect.objectContaining({ upsertedCount: expect.any(Number) }),
        perProvider: expect.any(Array),
      }),
    );
  });

  it('does not throw when the event publish fails', async () => {
    rabbitMQ.publish.mockRejectedValueOnce(new Error('broker down'));
    globalThis.fetch = mock200([
      { provider: 'OPENAI', modelKey: 'gpt-4o', displayName: 'GPT-4o' },
    ]) as unknown as typeof fetch;

    await expect(manager.syncAll()).resolves.toBeDefined();
  });

  describe('provider-published prices', () => {
    const priced = {
      provider: 'OPENAI',
      modelKey: 'gpt-4o',
      displayName: 'GPT-4o',
      inputCostPerMTokMicroUsd: 2_500_000,
      outputCostPerMTokMicroUsd: 10_000_000,
      cachedInputCostPerMTokMicroUsd: 1_250_000,
    };

    it('hands a snapshot entry that carries prices to the price book', async () => {
      globalThis.fetch = mock200([priced]) as unknown as typeof fetch;

      await manager.syncAll();

      // 20 is the registry default of routing.syncedPriceMaxChangeFactor: the old constant's value.
      expect(costs.applyPublishedPrices).toHaveBeenCalledWith(
        {
          provider: 'OPENAI',
          modelKey: 'gpt-4o',
          inputPerMillionMicroUsd: 2_500_000,
          outputPerMillionMicroUsd: 10_000_000,
          cachedInputPerMillionMicroUsd: 1_250_000,
        },
        20,
      );
    });

    it('passes the stored price guard to every model, read once for the whole run', async () => {
      const reader = createSettingsReader(async () => [
        storedRow(routingSettingsRegistry.settings.syncedPriceMaxChangeFactor.key, '5'),
      ]);
      await reader.refresh();
      const getSpy = vi.spyOn(reader, 'get');
      manager = await buildManager(reader);
      globalThis.fetch = mock200([
        priced,
        { ...priced, modelKey: 'gpt-4o-mini' },
      ]) as unknown as typeof fetch;

      await manager.syncAll();

      expect(costs.applyPublishedPrices).toHaveBeenCalledTimes(6);
      for (const call of costs.applyPublishedPrices.mock.calls) {
        expect(call[1]).toBe(5);
      }
      expect(getSpy).toHaveBeenCalledTimes(1);
    });

    it('writes no price when the price guard cannot be read, but still upserts the registry', async () => {
      // A reader that never loaded refuses (failMode Refuse): the guard must not fall back to a looser number.
      manager = await buildManager(createSettingsReader());
      globalThis.fetch = mock200([priced]) as unknown as typeof fetch;

      const result = await manager.syncAll();

      expect(costs.applyPublishedPrices).not.toHaveBeenCalled();
      expect(registryRepo.upsert).toHaveBeenCalled();
      expect(result.totals.upsertedCount).toBe(3);
    });

    it('does not price an entry that published no prices, or a local model', async () => {
      globalThis.fetch = mock200([
        { provider: 'OPENAI', modelKey: 'gpt-x', displayName: 'X' },
        { ...priced, modelKey: 'llama', isLocal: true },
      ]) as unknown as typeof fetch;

      await manager.syncAll();

      expect(costs.applyPublishedPrices).not.toHaveBeenCalled();
    });

    it('keeps the registry upsert and the sync alive when pricing throws', async () => {
      costs.applyPublishedPrices.mockRejectedValue(new Error('db down'));
      globalThis.fetch = mock200([priced]) as unknown as typeof fetch;

      const result = await manager.syncAll();

      expect(registryRepo.upsert).toHaveBeenCalled();
      expect(result.totals.skippedCount).toBe(0);
    });

    it('audits price coverage after the sync and survives an audit failure', async () => {
      costCatalog.auditCoverage.mockRejectedValue(new Error('connector down'));
      globalThis.fetch = mock200([priced]) as unknown as typeof fetch;

      await expect(manager.syncAll()).resolves.toBeDefined();
      expect(costCatalog.auditCoverage).toHaveBeenCalledTimes(1);
    });
  });
});
