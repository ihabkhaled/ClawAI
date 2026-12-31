import { type Mock, vi } from 'vitest';
import { Test, type TestingModule } from '@nestjs/testing';
import {
  CostConfidence,
  ModalityKind,
  ModelLifecycle,
  PrivacyClass,
  QualityTier,
} from '../../../generated/prisma';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { RouterModelRegistryRepository } from '../repositories/router-model-registry.repository';
import { prismaDouble } from '../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';

const baseFakeRow = {
  id: 'r1',
  provider: 'OPENAI',
  modelKey: 'gpt-4o',
  displayName: 'GPT-4o',
  family: 'gpt-4',
  connectorId: null,
  runtimeId: null,
  isLocal: false,
  isRouterOnly: false,
  isExecutionCapable: true,
  lifecycle: ModelLifecycle.ACTIVE,
  modalitiesIn: [ModalityKind.TEXT],
  modalitiesOut: [ModalityKind.TEXT],
  contextWindowTokens: 128000,
  maxOutputTokens: 16384,
  domainTags: [],
  notRecommendedFor: [],
  inputCostPer1M: { toString: () => '5.0' },
  outputCostPer1M: { toString: () => '15.0' },
  costConfidence: CostConfidence.EXACT,
  costClass: null,
  latencyP50Ms: 800,
  latencyP95Ms: 1500,
  latencyClass: null,
  qualityTier: QualityTier.S,
  hallucinationRisk: null,
  judgeSuitability: true,
  searchSuitability: false,
  fallbackSuitability: true,
  privacySupport: PrivacyClass.CLOUD_PERMITTED,
  metadataSource: 'seed',
  externalCardUrl: null,
  notes: null,
  createdAt: new Date('2026-01-01T00:00:00Z'),
  updatedAt: new Date('2026-01-01T00:00:00Z'),
  lastSyncedAt: null,
};

// A list column is asked with `ANY`; each value is its own raw condition.
function rawConditions(where: Record<string, unknown>): unknown[] {
  const parts = [where, ...((where['AND'] as Array<Record<string, unknown>> | undefined) ?? [])];
  return parts.flatMap((part) =>
    'raw' in part ? [{ raw: part['raw'], values: part['values'] }] : [],
  );
}

const hasListValue = (value: string, column: string): object => ({
  raw: '? = ANY(?::text[])',
  values: [value, `<${column}>`],
});

const lacksModalityOut = (value: string): object => ({
  raw: 'NOT (? = ANY(?::text[]))',
  values: [value, '<modalitiesOut>'],
});

describe('RouterModelRegistryRepository', () => {
  let repo: RouterModelRegistryRepository;
  let prisma: { routerModelRegistry: Record<string, Mock> };

  beforeEach(async () => {
    prisma = {
      routerModelRegistry: {
        findUnique: vi.fn(),
        findMany: vi.fn(),
        count: vi.fn(),
        create: vi.fn(),
        update: vi.fn(),
        upsert: vi.fn(),
      },
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        RouterModelRegistryRepository,
        { provide: PrismaService, useValue: prismaDouble(prisma) },
      ],
    }).compile();

    repo = module.get<RouterModelRegistryRepository>(RouterModelRegistryRepository);
  });

  describe('findById', () => {
    it('returns null when not found', async () => {
      prisma.routerModelRegistry.findUnique!.mockResolvedValue(null);
      const result = await repo.findById('missing');
      expect(result).toBeNull();
    });

    it('maps Decimal cost fields to string', async () => {
      prisma.routerModelRegistry.findUnique!.mockResolvedValue(baseFakeRow);
      const result = await repo.findById('r1');
      expect(result?.inputCostPer1M).toBe('5.0');
      expect(result?.outputCostPer1M).toBe('15.0');
    });
  });

  describe('parameter counts (ADR-234)', () => {
    it('maps the Decimal count columns to numbers', async () => {
      prisma.routerModelRegistry.findUnique!.mockResolvedValue({
        ...baseFakeRow,
        parameterCountBillions: { toNumber: () => 117 },
        activeParameterCountBillions: { toNumber: () => 5.1 },
      });
      const result = await repo.findById('r1');
      expect(result?.parameterCountBillions).toBe(117);
      expect(result?.activeParameterCountBillions).toBe(5.1);
    });

    it('maps an unset count to null', async () => {
      prisma.routerModelRegistry.findUnique!.mockResolvedValue({
        ...baseFakeRow,
        parameterCountBillions: null,
        activeParameterCountBillions: null,
      });
      const result = await repo.findById('r1');
      expect(result?.parameterCountBillions).toBeNull();
      expect(result?.activeParameterCountBillions).toBeNull();
    });

    it('lists the size columns of every live row only', async () => {
      prisma.routerModelRegistry.findMany!.mockResolvedValue([]);
      await repo.listSizeRows();
      expect(prisma.routerModelRegistry.findMany).toHaveBeenCalledWith({
        where: { lifecycle: { not: ModelLifecycle.REMOVED } },
        select: {
          provider: true,
          modelKey: true,
          contextWindowTokens: true,
          maxContextTokens: true,
          parameterCountBillions: true,
          activeParameterCountBillions: true,
        },
        orderBy: [{ provider: 'asc' }, { modelKey: 'asc' }],
      });
    });
  });

  describe('findByProviderAndModelKey', () => {
    it('queries by composite unique', async () => {
      prisma.routerModelRegistry.findUnique!.mockResolvedValue(baseFakeRow);
      await repo.findByProviderAndModelKey('OPENAI', 'gpt-4o');
      expect(prisma.routerModelRegistry.findUnique).toHaveBeenCalledWith({
        where: { provider: 'OPENAI', modelKey: 'gpt-4o' },
      });
    });
  });

  describe('list', () => {
    it('returns paginated payload', async () => {
      prisma.routerModelRegistry.findMany!.mockResolvedValue([baseFakeRow]);
      prisma.routerModelRegistry.count!.mockResolvedValue(1);
      const result = await repo.list({ skip: 0, take: 10 });
      expect(result.total).toBe(1);
      expect(result.items).toHaveLength(1);
    });

    it('filters by provider', async () => {
      prisma.routerModelRegistry.findMany!.mockResolvedValue([]);
      prisma.routerModelRegistry.count!.mockResolvedValue(0);
      await repo.list({ skip: 0, take: 10, provider: 'ANTHROPIC' });
      const findManyCall = prisma.routerModelRegistry.findMany!.mock.calls[0]![0];
      expect(findManyCall.where).toMatchObject({ provider: 'ANTHROPIC' });
    });

    it('builds case-insensitive OR search clause', async () => {
      prisma.routerModelRegistry.findMany!.mockResolvedValue([]);
      prisma.routerModelRegistry.count!.mockResolvedValue(0);
      await repo.list({ skip: 0, take: 10, search: 'opus' });
      const findManyCall = prisma.routerModelRegistry.findMany!.mock.calls[0]![0];
      expect(findManyCall.where.OR).toBeDefined();
      expect(findManyCall.where.OR.length).toBe(3);
    });
  });

  describe('findExecutionCandidates', () => {
    it('filters lifecycle=ACTIVE and execution-capable by default', async () => {
      prisma.routerModelRegistry.findMany!.mockResolvedValue([baseFakeRow]);
      await repo.findExecutionCandidates({});
      const call = prisma.routerModelRegistry.findMany!.mock.calls[0]![0];
      expect(call.where.lifecycle).toBe(ModelLifecycle.ACTIVE);
      expect(call.where.isExecutionCapable).toBe(true);
      expect(call.where.isRouterOnly).toBe(false);
    });

    it('honors excludeRouterOnly:false', async () => {
      prisma.routerModelRegistry.findMany!.mockResolvedValue([]);
      await repo.findExecutionCandidates({ excludeRouterOnly: false });
      const call = prisma.routerModelRegistry.findMany!.mock.calls[0]![0];
      expect(call.where.isRouterOnly).toBeUndefined();
    });

    it('requires every requested input modality', async () => {
      prisma.routerModelRegistry.findMany!.mockResolvedValue([]);
      await repo.findExecutionCandidates({
        requiredModalitiesIn: [ModalityKind.IMAGE_INPUT, ModalityKind.TEXT],
      });
      const call = prisma.routerModelRegistry.findMany!.mock.calls[0]![0];
      expect(rawConditions(call.where)).toEqual(
        expect.arrayContaining([
          hasListValue(ModalityKind.IMAGE_INPUT, 'modalitiesIn'),
          hasListValue(ModalityKind.TEXT, 'modalitiesIn'),
        ]),
      );
    });
  });

  describe('findExecutionCandidates media output', () => {
    const mediaKinds = [
      ModalityKind.IMAGE_OUTPUT,
      ModalityKind.VIDEO_OUTPUT,
      ModalityKind.AUDIO_OUTPUT,
    ];

    it('leaves media-output models out of a text candidate list', async () => {
      prisma.routerModelRegistry.findMany!.mockResolvedValue([]);
      await repo.findExecutionCandidates({});
      const call = prisma.routerModelRegistry.findMany!.mock.calls[0]![0];
      expect(rawConditions(call.where)).toEqual(mediaKinds.map(lacksModalityOut));
    });

    it('keeps them when a media output is asked for', async () => {
      prisma.routerModelRegistry.findMany!.mockResolvedValue([]);
      await repo.findExecutionCandidates({ requiredModalitiesOut: [ModalityKind.VIDEO_OUTPUT] });
      const call = prisma.routerModelRegistry.findMany!.mock.calls[0]![0];
      expect(rawConditions(call.where)).not.toEqual(
        expect.arrayContaining([expect.objectContaining({ raw: 'NOT (? = ANY(?::text[]))' })]),
      );
    });

    it('keeps them when includeMediaOutput is set', async () => {
      prisma.routerModelRegistry.findMany!.mockResolvedValue([]);
      await repo.findExecutionCandidates({ includeMediaOutput: true });
      const call = prisma.routerModelRegistry.findMany!.mock.calls[0]![0];
      expect(rawConditions(call.where)).not.toEqual(
        expect.arrayContaining([expect.objectContaining({ raw: 'NOT (? = ANY(?::text[]))' })]),
      );
    });
  });

  describe('softDelete', () => {
    it('sets lifecycle=REMOVED, never hard-deletes', async () => {
      prisma.routerModelRegistry.update!.mockResolvedValue({
        ...baseFakeRow,
        lifecycle: ModelLifecycle.REMOVED,
      });
      const result = await repo.softDelete('r1');
      expect(prisma.routerModelRegistry.update).toHaveBeenCalledWith({
        where: { id: 'r1' },
        data: { lifecycle: ModelLifecycle.REMOVED },
      });
      expect(result.lifecycle).toBe(ModelLifecycle.REMOVED);
    });
  });

  describe('upsert', () => {
    it('uses composite key', async () => {
      prisma.routerModelRegistry.upsert!.mockResolvedValue(baseFakeRow);
      await repo.upsert('OPENAI', 'gpt-4o', baseFakeRow as never, {
        displayName: 'GPT-4o (renamed)',
      });
      const call = prisma.routerModelRegistry.upsert!.mock.calls[0]![0];
      expect(call.where).toEqual({
        provider: 'OPENAI',
        modelKey: 'gpt-4o',
      });
    });
  });
});
