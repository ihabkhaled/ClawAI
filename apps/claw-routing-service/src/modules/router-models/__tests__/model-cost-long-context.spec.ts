import { vi } from 'vitest';
import { type ModelCostVersion } from '../../../generated/prisma';
import { publishModelCostSchema } from '../dto/publish-model-cost.dto';
import { ModelCostRepository } from '../repositories/model-cost.repository';
import { ModelCostService } from '../services/model-cost.service';
import { toModelCostCatalogRow } from '../utilities/model-cost-catalog.utility';
import { ratesAreUnchanged, toModelCostSnapshot } from '../utilities/model-cost-record.utility';
import { buildSyncedPriceInput, isRejection } from '../utilities/synced-model-price.utility';
import { routingSettingsRegistry } from '../../tunable-settings/settings/routing.settings';
import { prismaDouble } from '../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';

// The long-prompt tier: stored per price version, carried over like every other rate, shown to the
// admin price screen, and applied by the pre-flight estimate and the settlement figure.

// The registry default of routing.syncedPriceMaxChangeFactor: what the old constant was.
const MAX_CHANGE_FACTOR = routingSettingsRegistry.settings.syncedPriceMaxChangeFactor.default;

const row = (overrides: Partial<ModelCostVersion> = {}): ModelCostVersion =>
  ({
    id: 'row-1',
    provider: 'GEMINI',
    modelKey: 'gemini-3.1-pro-preview',
    version: 1,
    currency: 'USD',
    inputPerMillionMicroUsd: 2_000_000n,
    outputPerMillionMicroUsd: 12_000_000n,
    cachedInputPerMillionMicroUsd: 200_000n,
    audioInputPerMillionMicroUsd: null,
    cachedAudioInputPerMillionMicroUsd: null,
    cacheWritePerMillionMicroUsd: null,
    reasoningPerMillionMicroUsd: 12_000_000n,
    imagePerUnitMicroUsd: null,
    audioPerUnitMicroUsd: null,
    videoPerUnitMicroUsd: null,
    toolCallPerUnitMicroUsd: null,
    searchCallPerUnitMicroUsd: null,
    ttsPerCharacterMicroUsd: null,
    longContextThresholdTokens: 200_000n,
    longContextInputPerMillionMicroUsd: 4_000_000n,
    longContextCachedInputPerMillionMicroUsd: 400_000n,
    longContextOutputPerMillionMicroUsd: 18_000_000n,
    costClass: 'PREMIUM',
    confidence: 'ESTIMATED',
    source: 'SEED',
    isAdminOverride: false,
    localComputeOwnership: null,
    isActive: true,
    activeKey: 'GEMINI:gemini-3.1-pro-preview',
    effectiveFrom: new Date('2026-11-30T00:00:00.000Z'),
    retiredAt: null,
    lastVerifiedAt: null,
    createdAt: new Date('2026-11-30T00:00:00.000Z'),
    createdByUserId: null,
    notes: null,
    ...overrides,
  }) as ModelCostVersion;

const serviceOver = (seed: ModelCostVersion[]) => {
  const rows = [...seed];
  const modelCostVersion = {
    findUnique: vi.fn(
      async ({ where }: { where: { activeKey: string } }) =>
        rows.find((candidate) => candidate.activeKey === where.activeKey) ?? null,
    ),
    findMany: vi.fn(async () => []),
    update: vi.fn(async ({ where, data }: { where: { id: string }; data: object }) =>
      Object.assign(rows.find((candidate) => candidate.id === where.id) ?? {}, data),
    ),
    create: vi.fn(async ({ data }: { data: object }) => {
      const created = row({ ...(data as Partial<ModelCostVersion>), id: `row-${rows.length + 1}` });
      rows.push(created);
      return created;
    }),
  };
  const prisma = prismaDouble({
    modelCostVersion,
    $transaction: vi.fn(async (work: (tx: unknown) => unknown) => work({ modelCostVersion })),
  });
  return { rows, service: new ModelCostService(new ModelCostRepository(prisma)) };
};

describe('long-prompt tier on a price row', () => {
  it('is part of the snapshot every consumer prices from', () => {
    expect(toModelCostSnapshot(row())).toMatchObject({
      longContextThresholdTokens: 200_000,
      longContextInputPerMillionMicroUsd: 4_000_000,
      longContextCachedInputPerMillionMicroUsd: 400_000,
      longContextOutputPerMillionMicroUsd: 18_000_000,
    });
  });

  it('is on the admin price screen row', () => {
    expect(
      toModelCostCatalogRow(
        { provider: 'GEMINI', modelKey: 'gemini-3.1-pro-preview', displayName: null },
        toModelCostSnapshot(row()),
      ),
    ).toMatchObject({
      longContextThresholdTokens: 200_000,
      longContextInputPerMillionMicroUsd: 4_000_000,
      longContextCachedInputPerMillionMicroUsd: 400_000,
      longContextOutputPerMillionMicroUsd: 18_000_000,
    });
  });

  it('counts as a price change on its own', () => {
    expect(ratesAreUnchanged(row(), row())).toBe(true);
    expect(
      ratesAreUnchanged(row(), row({ longContextOutputPerMillionMicroUsd: 19_000_000n })),
    ).toBe(false);
    expect(ratesAreUnchanged(row(), row({ longContextThresholdTokens: null }))).toBe(false);
  });

  it('is carried over by a publish that does not mention it, and cleared by an explicit null', async () => {
    const dto = publishModelCostSchema.parse({
      provider: 'GEMINI',
      modelKey: 'gemini-3.1-pro-preview',
      inputPerMillionMicroUsd: 2_100_000,
      outputPerMillionMicroUsd: 12_100_000,
    });
    const kept = serviceOver([row()]);
    await kept.service.publishFromDto(dto, 'ADMIN_OVERRIDE', true);
    expect(kept.rows.at(-1)?.longContextInputPerMillionMicroUsd).toBe(4_000_000n);

    const cleared = serviceOver([row()]);
    await cleared.service.publishFromDto(
      publishModelCostSchema.parse({
        ...dto,
        longContextThresholdTokens: null,
        longContextInputPerMillionMicroUsd: null,
        longContextCachedInputPerMillionMicroUsd: null,
        longContextOutputPerMillionMicroUsd: null,
      }),
      'ADMIN_OVERRIDE',
      true,
    );
    expect(cleared.rows.at(-1)?.longContextThresholdTokens).toBeNull();
    expect(cleared.rows.at(-1)?.longContextOutputPerMillionMicroUsd).toBeNull();
  });

  it('prices the pre-flight estimate and the measured cost at the tier', async () => {
    const { service } = serviceOver([row()]);
    const long = await service.estimate({
      provider: 'GEMINI',
      modelKey: 'gemini-3.1-pro-preview',
      promptTokens: 300_000,
      maxOutputTokens: 1_000,
    });
    expect(long.costMicroUsd).toBe(1_218_000);
    const measured = await service.price({
      provider: 'GEMINI',
      modelKey: 'gemini-3.1-pro-preview',
      raw: {
        inputTokens: 300_000,
        cachedInputTokens: 0,
        reasoningTokens: 0,
        outputTokens: 1_000,
        toolCalls: 0,
        searchCalls: 0,
        imageUnits: 0,
      },
    });
    expect(measured.costMicroUsd).toBe(1_218_000);
  });
});

describe('publish validation of a long-prompt tier', () => {
  const base = {
    provider: 'GEMINI',
    modelKey: 'gemini-3.1-pro-preview',
    inputPerMillionMicroUsd: 2_000_000,
    outputPerMillionMicroUsd: 12_000_000,
  };

  it('refuses a zero threshold and a tier with only one side', () => {
    expect(
      publishModelCostSchema.safeParse({ ...base, longContextThresholdTokens: 0 }).success,
    ).toBe(false);
    expect(
      publishModelCostSchema.safeParse({ ...base, longContextInputPerMillionMicroUsd: 4_000_000 })
        .success,
    ).toBe(false);
    expect(
      publishModelCostSchema.safeParse({ ...base, longContextThresholdTokens: '' }).success,
    ).toBe(false);
  });

  it('keeps a request without any tier field valid, as before', () => {
    expect(publishModelCostSchema.safeParse(base).success).toBe(true);
  });
});

describe('synced prices and the tier', () => {
  const listed = {
    provider: 'OPENROUTER',
    modelKey: 'google/gemini-3.1-pro-preview',
    inputPerMillionMicroUsd: 2_000_000,
    outputPerMillionMicroUsd: 12_000_000,
    cachedInputPerMillionMicroUsd: 200_000,
  };
  const stored = row({ provider: 'OPENROUTER', modelKey: 'google/gemini-3.1-pro-preview' });

  it('keeps the stored tier when the listing publishes none', () => {
    const built = buildSyncedPriceInput(listed, stored, MAX_CHANGE_FACTOR);
    expect(isRejection(built)).toBe(false);
    expect(built).toMatchObject({
      longContextThresholdTokens: 200_000n,
      longContextOutputPerMillionMicroUsd: 18_000_000n,
    });
  });

  it('takes the tier, audio and cached-audio prices the listing publishes', () => {
    const built = buildSyncedPriceInput(
      {
        ...listed,
        audioInputPerMillionMicroUsd: 3_000_000,
        cachedAudioInputPerMillionMicroUsd: 300_000,
        longContext: {
          thresholdTokens: 200_000,
          inputPerMillionMicroUsd: 5_000_000,
          cachedInputPerMillionMicroUsd: undefined,
          outputPerMillionMicroUsd: 20_000_000,
        },
      },
      stored,
      MAX_CHANGE_FACTOR,
    );
    expect(built).toMatchObject({
      audioInputPerMillionMicroUsd: 3_000_000n,
      cachedAudioInputPerMillionMicroUsd: 300_000n,
      longContextThresholdTokens: 200_000n,
      longContextInputPerMillionMicroUsd: 5_000_000n,
      longContextCachedInputPerMillionMicroUsd: null,
      longContextOutputPerMillionMicroUsd: 20_000_000n,
    });
  });

  it('refuses an unusable audio or tier price instead of storing it', () => {
    expect(
      buildSyncedPriceInput(
        { ...listed, audioInputPerMillionMicroUsd: 0 },
        stored,
        MAX_CHANGE_FACTOR,
      ),
    ).toEqual({
      applied: false,
      reason: 'INVALID_PRICE',
    });
  });

  it('prices a listed image model at its image output rate, never at the text rate', () => {
    // OpenRouter google/gemini-3-pro-image, read 2026-11-30: $2 / $12 text, $120 per 1M image tokens.
    const built = buildSyncedPriceInput(
      {
        provider: 'OPENROUTER',
        modelKey: 'google/gemini-3-pro-image',
        inputPerMillionMicroUsd: 2_000_000,
        outputPerMillionMicroUsd: 12_000_000,
        cachedInputPerMillionMicroUsd: 200_000,
        imageOutputPerMillionMicroUsd: 120_000_000,
      },
      null,
      MAX_CHANGE_FACTOR,
    );
    expect(built).toMatchObject({
      outputPerMillionMicroUsd: 120_000_000n,
      costClass: 'ULTRA',
    });
  });

  it('still refuses a media model whose listing publishes no image output price', () => {
    expect(
      buildSyncedPriceInput(
        {
          provider: 'OPENROUTER',
          modelKey: 'google/gemini-3-pro-image',
          inputPerMillionMicroUsd: 2_000_000,
          outputPerMillionMicroUsd: 12_000_000,
          cachedInputPerMillionMicroUsd: undefined,
        },
        null,
        MAX_CHANGE_FACTOR,
      ),
    ).toEqual({ applied: false, reason: 'NOT_A_TOKEN_MODEL' });
  });

  it('never prices a video model from an image output field', () => {
    expect(
      buildSyncedPriceInput(
        {
          provider: 'OPENROUTER',
          modelKey: 'google/veo-3.1-generate',
          inputPerMillionMicroUsd: 2_000_000,
          outputPerMillionMicroUsd: 12_000_000,
          cachedInputPerMillionMicroUsd: undefined,
          imageOutputPerMillionMicroUsd: 120_000_000,
        },
        null,
        MAX_CHANGE_FACTOR,
      ),
    ).toEqual({ applied: false, reason: 'NOT_A_TOKEN_MODEL' });
  });
});

describe('a price written under the decorated id', () => {
  // Production, 2026-11-30: the administrator priced `models/gemini-4-argon`, auth asks for
  // `gemini-4-argon`, and the model settled at the dearest Gemini row ($2 in / $120 out).
  const decorated = row({
    id: 'admin-row',
    modelKey: 'models/gemini-4-argon',
    activeKey: 'GEMINI:models/gemini-4-argon',
    inputPerMillionMicroUsd: 2_000_000n,
    outputPerMillionMicroUsd: 10_000_000n,
    source: 'ADMIN_OVERRIDE',
    isAdminOverride: true,
    longContextThresholdTokens: null,
    longContextInputPerMillionMicroUsd: null,
    longContextCachedInputPerMillionMicroUsd: null,
    longContextOutputPerMillionMicroUsd: null,
  });

  it('is found when the model is asked for without the prefix', async () => {
    const { service } = serviceOver([decorated]);
    const snapshot = await service.getSnapshot('GEMINI', 'gemini-4-argon');
    expect(snapshot).toMatchObject({
      outputPerMillionMicroUsd: 10_000_000,
      isFallbackRate: false,
      isAdminOverride: true,
      isPriced: true,
    });
  });

  it('never takes over from a row under the exact id', async () => {
    const exact = row({
      id: 'exact-row',
      modelKey: 'gemini-4-argon',
      activeKey: 'GEMINI:gemini-4-argon',
      outputPerMillionMicroUsd: 20_000_000n,
    });
    const { service } = serviceOver([decorated, exact]);
    expect((await service.getSnapshot('GEMINI', 'gemini-4-argon')).outputPerMillionMicroUsd).toBe(
      20_000_000,
    );
  });
});
