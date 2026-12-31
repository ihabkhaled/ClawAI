import { vi } from 'vitest';
import { ZodValidationPipe } from '../../../app/pipes/zod-validation.pipe';
import { type ModelCostVersion } from '../../../generated/prisma';
import { ModelCostController } from '../controllers/model-cost.controller';
import { publishModelCostSchema } from '../dto/publish-model-cost.dto';
import { ModelCostRepository } from '../repositories/model-cost.repository';
import { type ModelCostCatalogService } from '../services/model-cost-catalog.service';
import { ModelCostService } from '../services/model-cost.service';
import { toModelCostCatalogRow } from '../utilities/model-cost-catalog.utility';
import { ratesAreUnchanged, toModelCostSnapshot } from '../utilities/model-cost-record.utility';
import { buildSyncedPriceInput } from '../utilities/synced-model-price.utility';
import { routingSettingsRegistry } from '../../tunable-settings/settings/routing.settings';
import { prismaDouble } from '../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';

// Google lists cached AUDIO apart from other cached input (2.5 Flash-Lite $0.03
// against $0.01 per million), so the price book carries a rate for it. It follows
// the same rules as every other rate. Real pipe, controller, service and
// repository; only Prisma is faked.

// The registry default of routing.syncedPriceMaxChangeFactor: what the old constant was.
const MAX_CHANGE_FACTOR = routingSettingsRegistry.settings.syncedPriceMaxChangeFactor.default;

const row = (overrides: Partial<ModelCostVersion> = {}): ModelCostVersion =>
  ({
    id: 'row-1',
    provider: 'ANTHROPIC',
    modelKey: 'claude-haiku-4-5',
    version: 1,
    currency: 'USD',
    inputPerMillionMicroUsd: 1_000_000n,
    outputPerMillionMicroUsd: 5_000_000n,
    cachedInputPerMillionMicroUsd: 100_000n,
    audioInputPerMillionMicroUsd: 1_500_000n,
    cacheWritePerMillionMicroUsd: 1_250_000n,
    reasoningPerMillionMicroUsd: 6_000_000n,
    imagePerUnitMicroUsd: 40_000n,
    audioPerUnitMicroUsd: 100n,
    videoPerUnitMicroUsd: 100_000n,
    toolCallPerUnitMicroUsd: 10_000n,
    searchCallPerUnitMicroUsd: 25_000n,
    ttsPerCharacterMicroUsd: 15n,
    costClass: 'PREMIUM',
    confidence: 'ESTIMATED',
    source: 'SEED',
    isAdminOverride: false,
    localComputeOwnership: null,
    isActive: true,
    activeKey: 'ANTHROPIC:claude-haiku-4-5',
    effectiveFrom: new Date('2026-07-01T00:00:00.000Z'),
    retiredAt: null,
    lastVerifiedAt: null,
    createdAt: new Date('2026-07-01T00:00:00.000Z'),
    createdByUserId: null,
    notes: null,
    ...overrides,
  }) as ModelCostVersion;

// Exactly the body `buildPublishModelCostRequest` in the frontend sends.
const adminPageBody = (overrides: Record<string, unknown> = {}): Record<string, unknown> => ({
  provider: 'ANTHROPIC',
  modelKey: 'claude-haiku-4-5',
  inputPerMillionMicroUsd: 1_100_000,
  outputPerMillionMicroUsd: 5_500_000,
  cachedInputPerMillionMicroUsd: 110_000,
  audioInputPerMillionMicroUsd: 1_500_000,
  costClass: 'PREMIUM',
  ...overrides,
});

const buildStack = (seed: ModelCostVersion[]) => {
  const rows = [...seed];
  const modelCostVersion = {
    findUnique: vi.fn(async ({ where }: { where: { activeKey: string } }) => {
      return rows.find((candidate) => candidate.activeKey === where.activeKey) ?? null;
    }),
    update: vi.fn(async ({ where, data }: { where: { id: string }; data: object }) => {
      const target = rows.find((candidate) => candidate.id === where.id);
      return Object.assign(target ?? {}, data);
    }),
    create: vi.fn(async ({ data }: { data: object }) => {
      const created = row({ ...(data as Partial<ModelCostVersion>), id: `row-${rows.length + 1}` });
      rows.push(created);
      return created;
    }),
  };
  const prisma = {
    modelCostVersion,
    $transaction: async (work: (tx: unknown) => Promise<unknown>) => work({ modelCostVersion }),
  };
  const service = new ModelCostService(new ModelCostRepository(prismaDouble(prisma)));
  const controller = new ModelCostController(service, {} as ModelCostCatalogService);
  const publish = async (body: Record<string, unknown>) =>
    controller.publish(
      new ZodValidationPipe(publishModelCostSchema).transform(body, { type: 'body' }) as never,
    );
  const createdData = (): Record<string, unknown> => {
    const call = modelCostVersion.create.mock.calls.at(-1);
    return (call?.[0] as { data: Record<string, unknown> }).data;
  };
  return { publish, createdData, service, rows };
};

describe('the cached audio rate in the price book', () => {
  const withCachedAudio = (): ModelCostVersion =>
    row({ cachedAudioInputPerMillionMicroUsd: 150_000n });

  it('publishes the rate an administrator sets', async () => {
    const { publish, createdData } = buildStack([row()]);

    await publish(adminPageBody({ cachedAudioInputPerMillionMicroUsd: 30_000 }));

    expect(createdData()).toMatchObject({ cachedAudioInputPerMillionMicroUsd: 30_000n });
  });

  it('carries it over when the request does not mention it, and clears it only on null', async () => {
    const kept = buildStack([withCachedAudio()]);
    await kept.publish(adminPageBody());
    expect(kept.createdData()).toMatchObject({ cachedAudioInputPerMillionMicroUsd: 150_000n });

    const cleared = buildStack([withCachedAudio()]);
    await cleared.publish(adminPageBody({ cachedAudioInputPerMillionMicroUsd: null }));
    expect(cleared.createdData()).toMatchObject({ cachedAudioInputPerMillionMicroUsd: null });
  });

  it('refuses an empty value instead of making cached audio free', async () => {
    const { publish, rows } = buildStack([withCachedAudio()]);

    await expect(
      publish(adminPageBody({ cachedAudioInputPerMillionMicroUsd: '' })),
    ).rejects.toThrow();
    expect(rows).toHaveLength(1);
  });

  it('serves it on the snapshot the wallet reads, as a number or null', () => {
    expect(toModelCostSnapshot(withCachedAudio()).cachedAudioInputPerMillionMicroUsd).toBe(150_000);
    expect(
      toModelCostSnapshot(row({ cachedAudioInputPerMillionMicroUsd: null }))
        .cachedAudioInputPerMillionMicroUsd,
    ).toBeNull();
  });

  it('survives a provider price sync, which never publishes it', () => {
    const built = buildSyncedPriceInput(
      {
        provider: 'GEMINI',
        modelKey: 'gemini-2.5-flash-lite',
        inputPerMillionMicroUsd: 1_100_000,
        outputPerMillionMicroUsd: 5_100_000,
        cachedInputPerMillionMicroUsd: undefined,
      },
      // A token model: a sync refuses a row that carries per-unit rates.
      row({
        cachedAudioInputPerMillionMicroUsd: 150_000n,
        imagePerUnitMicroUsd: null,
        audioPerUnitMicroUsd: null,
        videoPerUnitMicroUsd: null,
        ttsPerCharacterMicroUsd: null,
      }),
      MAX_CHANGE_FACTOR,
    );

    expect(built).toMatchObject({ cachedAudioInputPerMillionMicroUsd: 150_000n });
  });

  it('counts a changed cached audio rate as a changed price', () => {
    const current = withCachedAudio();

    expect(ratesAreUnchanged(current, current)).toBe(true);
    expect(ratesAreUnchanged(current, { ...current, cachedAudioInputPerMillionMicroUsd: 1n })).toBe(
      false,
    );
  });

  it('is a column on the admin catalogue row, null when the model has none', () => {
    const entry = { provider: 'ANTHROPIC', modelKey: 'claude-haiku-4-5', displayName: null };

    expect(
      toModelCostCatalogRow(entry, toModelCostSnapshot(withCachedAudio()))
        .cachedAudioInputPerMillionMicroUsd,
    ).toBe(150_000);
    expect(
      toModelCostCatalogRow(
        entry,
        toModelCostSnapshot(row({ cachedAudioInputPerMillionMicroUsd: null })),
      ).cachedAudioInputPerMillionMicroUsd,
    ).toBeNull();
  });
});
