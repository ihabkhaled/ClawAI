import { vi } from 'vitest';
import { ZodValidationPipe } from '../../../app/pipes/zod-validation.pipe';
import { type ModelCostVersion } from '../../../generated/prisma';
import { ModelCostController } from '../controllers/model-cost.controller';
import { publishModelCostSchema } from '../dto/publish-model-cost.dto';
import { ModelCostRepository } from '../repositories/model-cost.repository';
import { type ModelCostCatalogService } from '../services/model-cost-catalog.service';
import { ModelCostService } from '../services/model-cost.service';
import { routingSettingsRegistry } from '../../tunable-settings/settings/routing.settings';
import { prismaDouble } from '../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';

// A publish mints a whole new version. The admin Model Prices form sends only
// four rates, so every rate it does not send has to be carried over from the
// version being replaced, or usage is billed at the wrong price. Real pipe,
// controller, service and repository; only Prisma is faked.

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

const CARRIED = {
  cacheWritePerMillionMicroUsd: 1_250_000n,
  reasoningPerMillionMicroUsd: 6_000_000n,
  imagePerUnitMicroUsd: 40_000n,
  audioPerUnitMicroUsd: 100n,
  videoPerUnitMicroUsd: 100_000n,
  toolCallPerUnitMicroUsd: 10_000n,
  searchCallPerUnitMicroUsd: 25_000n,
  ttsPerCharacterMicroUsd: 15n,
};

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

describe('publishing a model price keeps the rates the request does not mention', () => {
  it('carries every unsent rate over from the version being replaced', async () => {
    const { publish, createdData, rows } = buildStack([row()]);

    await expect(publish(adminPageBody())).resolves.toEqual({ version: 2 });

    expect(createdData()).toMatchObject({
      ...CARRIED,
      inputPerMillionMicroUsd: 1_100_000n,
      outputPerMillionMicroUsd: 5_500_000n,
      cachedInputPerMillionMicroUsd: 110_000n,
      audioInputPerMillionMicroUsd: 1_500_000n,
      source: 'ADMIN_OVERRIDE',
      isAdminOverride: true,
    });
    // The replaced version is retired with its rates untouched.
    expect(rows[0]).toMatchObject({ isActive: false, activeKey: null, ...CARRIED });
  });

  it('clears a rate only when the request sends an explicit null', async () => {
    const { publish, createdData } = buildStack([row()]);

    await publish(
      adminPageBody({
        cachedInputPerMillionMicroUsd: null,
        cacheWritePerMillionMicroUsd: null,
        imagePerUnitMicroUsd: null,
      }),
    );

    expect(createdData()).toMatchObject({
      cachedInputPerMillionMicroUsd: null,
      cacheWritePerMillionMicroUsd: null,
      imagePerUnitMicroUsd: null,
      reasoningPerMillionMicroUsd: 6_000_000n,
      ttsPerCharacterMicroUsd: 15n,
    });
  });

  it('keeps an explicit zero as zero', async () => {
    const { publish, createdData } = buildStack([row()]);

    await publish(adminPageBody({ reasoningPerMillionMicroUsd: 0 }));

    expect(createdData()['reasoningPerMillionMicroUsd']).toBe(0n);
  });

  it('keeps the token pair and the cost class when the request names neither', async () => {
    const { publish, createdData } = buildStack([row()]);

    await publish({
      provider: 'ANTHROPIC',
      modelKey: 'claude-haiku-4-5',
      cacheWritePerMillionMicroUsd: 1_375_000,
    });

    expect(createdData()).toMatchObject({
      inputPerMillionMicroUsd: 1_000_000n,
      outputPerMillionMicroUsd: 5_000_000n,
      cachedInputPerMillionMicroUsd: 100_000n,
      cacheWritePerMillionMicroUsd: 1_375_000n,
      costClass: 'PREMIUM',
    });
  });

  it.each([
    ['input alone', { inputPerMillionMicroUsd: 1 }],
    ['output alone', { outputPerMillionMicroUsd: 1 }],
    ['null input alone', { inputPerMillionMicroUsd: null }],
    ['one null, one number', { inputPerMillionMicroUsd: null, outputPerMillionMicroUsd: 1 }],
  ])('still refuses a half-mentioned token pair (%s)', (_label, pair) => {
    const result = publishModelCostSchema.safeParse({
      provider: 'ANTHROPIC',
      modelKey: 'claude-haiku-4-5',
      ...pair,
    });

    expect(result.success).toBe(false);
  });

  it('starts a model with no earlier price with unsent rates empty and the class of its price', async () => {
    const { publish, createdData } = buildStack([]);

    await publish({
      provider: 'OPENAI',
      modelKey: 'brand-new',
      inputPerMillionMicroUsd: 1,
      outputPerMillionMicroUsd: 2,
    });

    expect(createdData()).toMatchObject({
      version: 1,
      cacheWritePerMillionMicroUsd: null,
      reasoningPerMillionMicroUsd: null,
      imagePerUnitMicroUsd: null,
      costClass: 'CHEAP',
    });
  });

  it.each([
    [
      'a dear price',
      { inputPerMillionMicroUsd: 8_000_000, outputPerMillionMicroUsd: 40_000_000 },
      'ULTRA',
    ],
    [
      'a middle price',
      { inputPerMillionMicroUsd: 3_000_000, outputPerMillionMicroUsd: 15_000_000 },
      'PREMIUM',
    ],
    ['a free price', { inputPerMillionMicroUsd: 0, outputPerMillionMicroUsd: 0 }, 'FREE'],
    ['a per-picture price', { imagePerUnitMicroUsd: 40_000 }, 'STANDARD'],
  ])('derives the class of a first publish from %s', async (_label, rates, expected) => {
    const { publish, createdData } = buildStack([]);

    await publish({ provider: 'OPENAI', modelKey: 'brand-new', ...rates });

    expect(createdData()).toMatchObject({ costClass: expected });
  });

  it('keeps the class an administrator picked for a first price', async () => {
    const { publish, createdData } = buildStack([]);

    await publish({
      provider: 'OPENAI',
      modelKey: 'brand-new',
      inputPerMillionMicroUsd: 1,
      outputPerMillionMicroUsd: 2,
      costClass: 'PREMIUM',
    });

    expect(createdData()).toMatchObject({ costClass: 'PREMIUM' });
  });

  // `claude-haiku-4-5-20251001` is billed from the family row. The first row
  // published under the dated id takes that row's place for the model.
  it.each([
    ['a dated snapshot', 'claude-haiku-4-5-20251001'],
    ['a decorated id', 'models/claude-haiku-4-5'],
  ])('carries over from the row %s was billed from', async (_label, modelKey) => {
    const { publish, createdData, rows } = buildStack([row()]);

    await publish(adminPageBody({ modelKey }));

    expect(createdData()).toMatchObject({ ...CARRIED, modelKey, version: 1 });
    // The family row prices other ids too, so it stays active.
    expect(rows[0]).toMatchObject({ isActive: true });
  });

  it('never copies another model, even one with a longer name', async () => {
    const { publish, createdData } = buildStack([row()]);

    await publish(adminPageBody({ modelKey: 'claude-haiku-4-5-mini' }));

    expect(createdData()).toMatchObject({
      cacheWritePerMillionMicroUsd: null,
      imagePerUnitMicroUsd: null,
    });
  });

  it('keeps the family rates when a provider sync first prices a dated id', async () => {
    const tokenOnly = row({
      imagePerUnitMicroUsd: null,
      audioPerUnitMicroUsd: null,
      videoPerUnitMicroUsd: null,
      ttsPerCharacterMicroUsd: null,
    });
    const { service, createdData } = buildStack([tokenOnly]);

    await service.applyPublishedPrices(
      {
        provider: 'ANTHROPIC',
        modelKey: 'claude-haiku-4-5-20251001',
        inputPerMillionMicroUsd: 1_100_000,
        outputPerMillionMicroUsd: 5_500_000,
        cachedInputPerMillionMicroUsd: undefined,
      },
      MAX_CHANGE_FACTOR,
    );

    expect(createdData()).toMatchObject({
      cacheWritePerMillionMicroUsd: 1_250_000n,
      reasoningPerMillionMicroUsd: 6_000_000n,
      toolCallPerUnitMicroUsd: 10_000n,
      searchCallPerUnitMicroUsd: 25_000n,
      inputPerMillionMicroUsd: 1_100_000n,
      cachedInputPerMillionMicroUsd: 100_000n,
      audioInputPerMillionMicroUsd: 1_500_000n,
      costClass: 'PREMIUM',
      source: 'PROVIDER_SYNC',
    });
  });

  // A token price cannot describe a per-image model. Taking over the id with one
  // would bill every image at nothing.
  it('does not let a sync replace a per-unit family price with a token price', async () => {
    const { service, rows } = buildStack([row()]);

    await expect(
      service.applyPublishedPrices(
        {
          provider: 'ANTHROPIC',
          modelKey: 'claude-haiku-4-5-20251001',
          inputPerMillionMicroUsd: 1_100_000,
          outputPerMillionMicroUsd: 5_500_000,
          cachedInputPerMillionMicroUsd: undefined,
        },
        MAX_CHANGE_FACTOR,
      ),
    ).resolves.toEqual({ applied: false, reason: 'NOT_A_TOKEN_MODEL' });

    expect(rows).toHaveLength(1);
  });
});
