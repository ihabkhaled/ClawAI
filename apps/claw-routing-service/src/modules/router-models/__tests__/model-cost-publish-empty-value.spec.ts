import { vi } from 'vitest';
import { ZodValidationPipe } from '../../../app/pipes/zod-validation.pipe';
import { type ModelCostVersion } from '../../../generated/prisma';
import { ModelCostController } from '../controllers/model-cost.controller';
import { publishModelCostSchema } from '../dto/publish-model-cost.dto';
import { ModelCostRepository } from '../repositories/model-cost.repository';
import { type ModelCostCatalogService } from '../services/model-cost-catalog.service';
import { ModelCostService } from '../services/model-cost.service';
import { prismaDouble } from '../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';

// An empty value must never become a price. `Number('')`, `Number(false)` and
// `Number([])` are all 0, so a coercing schema published a rate of 0 (a free
// model, or free cached/audio tokens) from a blank input. Real pipe,
// controller, service and repository; only Prisma is faked.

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

const RATE_FIELDS = [
  'inputPerMillionMicroUsd',
  'outputPerMillionMicroUsd',
  'cachedInputPerMillionMicroUsd',
  'audioInputPerMillionMicroUsd',
  'cachedAudioInputPerMillionMicroUsd',
  'cacheWritePerMillionMicroUsd',
  'reasoningPerMillionMicroUsd',
  'imagePerUnitMicroUsd',
  'audioPerUnitMicroUsd',
  'videoPerUnitMicroUsd',
  'toolCallPerUnitMicroUsd',
  'searchCallPerUnitMicroUsd',
  'ttsPerCharacterMicroUsd',
] as const;

// Every one of these becomes 0 (or 1) through `Number(...)`.
const NOT_A_RATE: ReadonlyArray<[string, unknown]> = [
  ['an empty string', ''],
  ['blank spaces', '   '],
  ['a newline', '\n'],
  ['false', false],
  ['true', true],
  ['an empty array', []],
  ['a one-item array', ['5']],
  ['a hex string', '0x0'],
  ['an exponent string', '0e5'],
  ['a decimal string', '0.0'],
  ['a signed string', '-0'],
];

describe('publishing a price never turns an empty value into a rate of 0', () => {
  it.each(NOT_A_RATE)('rejects %s in every rate field and writes nothing', async (_name, value) => {
    for (const field of RATE_FIELDS) {
      const { publish, rows } = buildStack([row()]);

      await expect(publish(adminPageBody({ [field]: value }))).rejects.toThrow();

      expect(rows, field).toHaveLength(1);
      expect(rows[0], field).toMatchObject({ isActive: true });
    }
  });

  it('rejects an input and output pair that are both empty strings (a silently free model)', async () => {
    const { publish, rows } = buildStack([row()]);

    await expect(
      publish(adminPageBody({ inputPerMillionMicroUsd: '', outputPerMillionMicroUsd: '' })),
    ).rejects.toThrow();
    expect(rows).toHaveLength(1);
  });

  it('still publishes a real 0 written as 0, as a number or as a digit string', async () => {
    for (const zero of [0, '0']) {
      const { publish, createdData } = buildStack([row()]);

      await publish(
        adminPageBody({
          inputPerMillionMicroUsd: zero,
          outputPerMillionMicroUsd: zero,
          cachedInputPerMillionMicroUsd: zero,
        }),
      );

      expect(createdData()).toMatchObject({
        inputPerMillionMicroUsd: 0n,
        outputPerMillionMicroUsd: 0n,
        cachedInputPerMillionMicroUsd: 0n,
      });
    }
  });

  it('keeps accepting a digit string, an explicit null and an omitted rate', async () => {
    const { publish, createdData } = buildStack([row()]);

    await publish(
      adminPageBody({
        inputPerMillionMicroUsd: '2500000',
        cachedInputPerMillionMicroUsd: null,
        audioInputPerMillionMicroUsd: undefined,
      }),
    );

    expect(createdData()).toMatchObject({
      inputPerMillionMicroUsd: 2_500_000n,
      cachedInputPerMillionMicroUsd: null,
      audioInputPerMillionMicroUsd: 1_500_000n,
    });
  });

  it('still bounds the rate', () => {
    for (const bad of [-1, 1.5, 1_000_000_001, '1000000001', Number.NaN]) {
      expect(
        publishModelCostSchema.safeParse(adminPageBody({ imagePerUnitMicroUsd: bad })).success,
        String(bad),
      ).toBe(false);
    }
  });
});
