import { type Mock, vi } from 'vitest';
import { EventPattern } from '@claw/shared-types';
import { type RabbitMQService } from '@claw/shared-rabbitmq';
import { publishModelCostSchema } from '../dto/publish-model-cost.dto';
import { ModelCostService } from '../services/model-cost.service';
import { type ModelCostRepository } from '../repositories/model-cost.repository';
import { type PublishModelCostInput } from '../types/model-cost.types';
import { AppConfig } from '../../../app/config/app.config';
import { CostClass, CostConfidence, ModelCostSource } from '../../../generated/prisma';

const baseRecord = (overrides: Record<string, unknown> = {}) => ({
  id: 'c1',
  provider: 'OPENAI',
  modelKey: 'gpt-4o',
  version: 3,
  currency: 'USD',
  inputPerMillionMicroUsd: 2_500_000n,
  outputPerMillionMicroUsd: 10_000_000n,
  cachedInputPerMillionMicroUsd: 1_250_000n,
  audioInputPerMillionMicroUsd: null,
  cachedAudioInputPerMillionMicroUsd: null,
  cacheWritePerMillionMicroUsd: null,
  reasoningPerMillionMicroUsd: null,
  imagePerUnitMicroUsd: null,
  audioPerUnitMicroUsd: null,
  videoPerUnitMicroUsd: null,
  toolCallPerUnitMicroUsd: null,
  searchCallPerUnitMicroUsd: null,
  ttsPerCharacterMicroUsd: null,
  longContextThresholdTokens: null,
  longContextInputPerMillionMicroUsd: null,
  longContextCachedInputPerMillionMicroUsd: null,
  longContextOutputPerMillionMicroUsd: null,
  costClass: 'PREMIUM',
  confidence: 'EXACT',
  source: 'PROVIDER_SYNC',
  isAdminOverride: false,
  localComputeOwnership: null,
  isActive: true,
  activeKey: 'OPENAI:gpt-4o',
  effectiveFrom: new Date('2026-07-01T00:00:00.000Z'),
  retiredAt: null,
  lastVerifiedAt: new Date('2026-07-20T00:00:00.000Z'),
  createdAt: new Date('2026-07-01T00:00:00.000Z'),
  createdByUserId: null,
  notes: null,
  ...overrides,
});

const syncInput = (overrides: Partial<PublishModelCostInput> = {}): PublishModelCostInput => ({
  provider: 'OPENAI',
  modelKey: 'gpt-4o',
  currency: 'USD',
  inputPerMillionMicroUsd: 2_500_000n,
  outputPerMillionMicroUsd: 10_000_000n,
  cachedInputPerMillionMicroUsd: 1_250_000n,
  audioInputPerMillionMicroUsd: null,
  cachedAudioInputPerMillionMicroUsd: null,
  cacheWritePerMillionMicroUsd: null,
  reasoningPerMillionMicroUsd: null,
  imagePerUnitMicroUsd: null,
  audioPerUnitMicroUsd: null,
  videoPerUnitMicroUsd: null,
  toolCallPerUnitMicroUsd: null,
  searchCallPerUnitMicroUsd: null,
  codeRunPerUnitMicroUsd: null,
  ttsPerCharacterMicroUsd: null,
  longContextThresholdTokens: null,
  longContextInputPerMillionMicroUsd: null,
  longContextCachedInputPerMillionMicroUsd: null,
  longContextOutputPerMillionMicroUsd: null,
  costClass: CostClass.PREMIUM,
  confidence: CostConfidence.ESTIMATED,
  source: ModelCostSource.PROVIDER_SYNC,
  isAdminOverride: false,
  localComputeOwnership: null,
  createdByUserId: null,
  notes: null,
  ...overrides,
});

const mockConfig = (ownership: string, rate: number): void => {
  vi.spyOn(AppConfig, 'get').mockReturnValue({
    LOCAL_COMPUTE_OWNERSHIP: ownership,
    LOCAL_COMPUTE_COST_PER_MILLION_MICRO_USD: rate,
  } as unknown as ReturnType<typeof AppConfig.get>);
};

describe('ModelCostService', () => {
  let service: ModelCostService;
  let repository: {
    findActive: Mock;
    listActive: Mock;
    listVersions: Mock;
    publish: Mock;
    touchVerified: Mock;
  };
  let rabbitMQ: { publish: Mock };

  beforeEach(() => {
    repository = {
      findActive: vi.fn(),
      listActive: vi.fn(),
      listVersions: vi.fn(),
      publish: vi.fn().mockResolvedValue({ version: 4 }),
      touchVerified: vi.fn(),
    };
    rabbitMQ = { publish: vi.fn().mockResolvedValue(undefined) };
    service = new ModelCostService(
      repository as unknown as ModelCostRepository,
      rabbitMQ as unknown as RabbitMQService,
    );
    mockConfig('USER_OWNED', 0);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('getSnapshot', () => {
    it('returns the active versioned rates as a priced snapshot', async () => {
      repository.findActive.mockResolvedValue(baseRecord());
      const snapshot = await service.getSnapshot('OPENAI', 'gpt-4o');
      expect(snapshot).toMatchObject({
        provider: 'OPENAI',
        model: 'gpt-4o',
        version: 3,
        inputPerMillionMicroUsd: 2_500_000,
        outputPerMillionMicroUsd: 10_000_000,
        costClass: 'PREMIUM',
        isPriced: true,
      });
    });

    it('marks a cloud model with no registry row as UNPRICED, not free', async () => {
      // An unpriced model is unbounded provider spend. Treating it as free would
      // let a limited plan run the most expensive model in the catalog.
      repository.findActive.mockResolvedValue(null);
      const snapshot = await service.getSnapshot('ANTHROPIC', 'claude-opus-5');
      expect(snapshot.isPriced).toBe(false);
      expect(snapshot.inputPerMillionMicroUsd).toBeNull();
    });

    it('marks a half-priced row as UNPRICED when only the input rate is known', async () => {
      repository.findActive.mockResolvedValue(baseRecord({ outputPerMillionMicroUsd: null }));
      const snapshot = await service.getSnapshot('OPENAI', 'gpt-4o');
      expect(snapshot.isPriced).toBe(false);
    });

    it('prices user-owned local compute at zero', async () => {
      repository.findActive.mockResolvedValue(null);
      mockConfig('USER_OWNED', 0);
      const snapshot = await service.getSnapshot('OLLAMA', 'gemma3:4b');
      expect(snapshot).toMatchObject({
        isPriced: true,
        inputPerMillionMicroUsd: 0,
        outputPerMillionMicroUsd: 0,
        costClass: 'FREE',
        localComputeOwnership: 'USER_OWNED',
      });
    });

    it('prices platform-hosted local compute at the configured rate', async () => {
      repository.findActive.mockResolvedValue(null);
      mockConfig('PLATFORM_HOSTED', 40_000);
      const snapshot = await service.getSnapshot('LLAMACPP', 'kimi-k2');
      expect(snapshot).toMatchObject({
        isPriced: true,
        inputPerMillionMicroUsd: 40_000,
        outputPerMillionMicroUsd: 40_000,
        costClass: 'CHEAP',
        localComputeOwnership: 'PLATFORM_HOSTED',
      });
    });

    it('fails CLOSED when hosting local compute with a zero cost estimate', async () => {
      // Someone pays for that GPU. A zero rate here is a misconfiguration, and
      // treating it as free would serve unlimited uncosted inference.
      repository.findActive.mockResolvedValue(null);
      mockConfig('PLATFORM_HOSTED', 0);
      const snapshot = await service.getSnapshot('OLLAMA', 'gemma3:4b');
      expect(snapshot.isPriced).toBe(false);
    });

    it('recognises local providers case-insensitively', async () => {
      repository.findActive.mockResolvedValue(null);
      mockConfig('USER_OWNED', 0);
      const snapshot = await service.getSnapshot('ollama', 'gemma3:4b');
      expect(snapshot.isPriced).toBe(true);
    });
  });

  describe('resolveCostClasses', () => {
    it('returns the class a send would resolve for each model', async () => {
      const rows = new Map([
        ['OPENAI/gpt-4o', baseRecord()],
        ['OPENAI/gpt-5.4-mini', baseRecord({ modelKey: 'gpt-5.4-mini', costClass: 'STANDARD' })],
      ]);
      repository.findActive.mockImplementation((provider: string, model: string) =>
        Promise.resolve(rows.get(`${provider}/${model}`) ?? null),
      );

      const result = await service.resolveCostClasses([
        { provider: 'OPENAI', model: 'gpt-4o' },
        { provider: 'OPENAI', model: 'gpt-5.4-mini' },
        { provider: 'ANTHROPIC', model: 'claude-unknown' },
      ]);

      expect(result).toEqual([
        {
          provider: 'OPENAI',
          model: 'gpt-4o',
          costClass: 'PREMIUM',
          priceBand: expect.any(String),
        },
        {
          provider: 'OPENAI',
          model: 'gpt-5.4-mini',
          costClass: 'STANDARD',
          priceBand: expect.any(String),
        },
        { provider: 'ANTHROPIC', model: 'claude-unknown', costClass: null, priceBand: null },
      ]);
    });

    it('says whether each model is above the free plan price limit, never the rate', async () => {
      const rows = new Map([
        ['OPENAI/gpt-4o', baseRecord()],
        [
          'OPENAI/gpt-mini',
          baseRecord({ modelKey: 'gpt-mini', outputPerMillionMicroUsd: 600_000n }),
        ],
      ]);
      repository.findActive.mockImplementation((provider: string, model: string) =>
        Promise.resolve(rows.get(`${provider}/${model}`) ?? null),
      );

      const result = await service.resolveCostClasses(
        [
          { provider: 'OPENAI', model: 'gpt-4o' },
          { provider: 'OPENAI', model: 'gpt-mini' },
        ],
        5_000_000,
      );

      expect(result.map((entry) => entry.aboveFreeCap)).toEqual([true, false]);
      expect(JSON.stringify(result)).not.toContain('10000000');
    });

    it('a price exactly at the limit is covered', async () => {
      repository.findActive.mockResolvedValue(baseRecord());
      const result = await service.resolveCostClasses(
        [{ provider: 'OPENAI', model: 'gpt-4o' }],
        10_000_000,
      );
      expect(result[0]?.aboveFreeCap).toBe(false);
    });

    it('adds no flag without a limit', async () => {
      repository.findActive.mockResolvedValue(baseRecord());
      const none = await service.resolveCostClasses([{ provider: 'OPENAI', model: 'gpt-4o' }]);
      const nulled = await service.resolveCostClasses(
        [{ provider: 'OPENAI', model: 'gpt-4o' }],
        null,
      );
      expect('aboveFreeCap' in (none[0] ?? {})).toBe(false);
      expect('aboveFreeCap' in (nulled[0] ?? {})).toBe(false);
    });

    it('resolves a list longer than one batch without dropping or reordering a model', async () => {
      repository.findActive.mockResolvedValue(baseRecord({ costClass: 'CHEAP' }));
      const models = Array.from({ length: 40 }, (_, index) => ({
        provider: 'OPENAI',
        model: `m-${String(index)}`,
      }));

      const result = await service.resolveCostClasses(models);

      expect(result.map((entry) => entry.model)).toEqual(models.map((entry) => entry.model));
      expect(result.every((entry) => entry.costClass === 'CHEAP')).toBe(true);
    });
  });

  describe('applySyncedRates', () => {
    it('refuses to overwrite an active administrator override', async () => {
      // A nightly scrape must never replace a hand-negotiated enterprise rate.
      repository.findActive.mockResolvedValue(baseRecord({ isAdminOverride: true }));
      const result = await service.applySyncedRates(syncInput());
      expect(result).toEqual({ applied: false, reason: 'ADMIN_OVERRIDE_ACTIVE' });
      expect(repository.publish).not.toHaveBeenCalled();
    });

    it('refreshes verification instead of minting a version when rates are unchanged', async () => {
      repository.findActive.mockResolvedValue(baseRecord());
      const result = await service.applySyncedRates(syncInput());
      expect(result).toEqual({ applied: false, reason: 'RATES_UNCHANGED' });
      expect(repository.touchVerified).toHaveBeenCalledWith('c1');
      expect(repository.publish).not.toHaveBeenCalled();
    });

    it('publishes a new version when a rate actually changed', async () => {
      repository.findActive.mockResolvedValue(baseRecord());
      const result = await service.applySyncedRates(
        syncInput({ outputPerMillionMicroUsd: 12_000_000n }),
      );
      expect(result).toEqual({ applied: true, version: 4 });
      expect(repository.publish).toHaveBeenCalledTimes(1);
    });

    it('publishes when no active row exists yet', async () => {
      repository.findActive.mockResolvedValue(null);
      const result = await service.applySyncedRates(syncInput());
      expect(result).toEqual({ applied: true, version: 4 });
    });

    it('never marks a synced publish as an admin override', async () => {
      repository.findActive.mockResolvedValue(null);
      await service.applySyncedRates(syncInput({ isAdminOverride: true }));
      expect(repository.publish).toHaveBeenCalledWith(
        expect.objectContaining({ isAdminOverride: false }),
        null,
        expect.anything(),
      );
    });
  });

  describe('estimate', () => {
    it('prices the worst case from prompt and max output tokens', async () => {
      repository.findActive.mockResolvedValue(baseRecord());
      const quote = await service.estimate({
        provider: 'OPENAI',
        modelKey: 'gpt-4o',
        promptTokens: 1_000,
        maxOutputTokens: 1_000,
      });
      // 1000 * 2.5 + 1000 * 10 = 12,500 micro-USD, and 1 micro-USD == 1
      // weighted token by the normalization identity.
      expect(quote).toEqual({ weightedTokens: 12_500, costMicroUsd: 12_500, isPriced: true });
    });

    it('reports isPriced false rather than a zero cost for an unpriced model', async () => {
      repository.findActive.mockResolvedValue(null);
      const quote = await service.estimate({
        provider: 'ANTHROPIC',
        modelKey: 'unknown-model',
        promptTokens: 1_000,
        maxOutputTokens: 1_000,
      });
      expect(quote.isPriced).toBe(false);
    });
  });

  describe('price', () => {
    it('prices measured usage including the cheaper cached-input rate', async () => {
      repository.findActive.mockResolvedValue(baseRecord());
      const quote = await service.price({
        provider: 'OPENAI',
        modelKey: 'gpt-4o',
        raw: {
          inputTokens: 1_000,
          cachedInputTokens: 1_000,
          reasoningTokens: 0,
          outputTokens: 500,
          toolCalls: 0,
          searchCalls: 0,
          imageUnits: 0,
        },
      });
      // 1000*2.5 + 1000*1.25 + 500*10 = 2500 + 1250 + 5000
      expect(quote.costMicroUsd).toBe(8_750);
      expect(quote.weightedTokens).toBe(8_750);
    });

    it('falls back to the standard input rate when no cached rate is published', async () => {
      repository.findActive.mockResolvedValue(baseRecord({ cachedInputPerMillionMicroUsd: null }));
      const quote = await service.price({
        provider: 'OPENAI',
        modelKey: 'gpt-4o',
        raw: {
          inputTokens: 0,
          cachedInputTokens: 1_000,
          reasoningTokens: 0,
          outputTokens: 0,
          toolCalls: 0,
          searchCalls: 0,
          imageUnits: 0,
        },
      });
      // "We don't know" must not round down to free.
      expect(quote.costMicroUsd).toBe(2_500);
    });

    it('reports isPriced false for an unpriced model', async () => {
      repository.findActive.mockResolvedValue(null);
      const quote = await service.price({
        provider: 'GROK',
        modelKey: 'grok-4',
        raw: {
          inputTokens: 100,
          cachedInputTokens: 0,
          reasoningTokens: 0,
          outputTokens: 100,
          toolCalls: 0,
          searchCalls: 0,
          imageUnits: 0,
        },
      });
      expect(quote).toEqual({ weightedTokens: 0, costMicroUsd: 0, isPriced: false });
    });
  });

  it('publish returns the newly minted version', async () => {
    const version = await service.publish(syncInput());
    expect(version).toBe(4);
  });

  // The admin price form sends the audio input rate (micro-USD per million audio
  // tokens). It must reach the column as the same integer, and an empty field
  // must stay null (billed at the input rate), never become 0 (free audio).
  it('publishFromDto keeps the admin audio input rate, and null stays null', async () => {
    const dto = publishModelCostSchema.parse({
      provider: 'GEMINI',
      modelKey: 'gemini-2.5-flash-lite',
      inputPerMillionMicroUsd: 100_000,
      outputPerMillionMicroUsd: 400_000,
      audioInputPerMillionMicroUsd: 300_000,
    });

    await service.publishFromDto(dto, ModelCostSource.ADMIN_OVERRIDE, true);
    expect(repository.publish).toHaveBeenLastCalledWith(
      expect.objectContaining({ audioInputPerMillionMicroUsd: 300_000n, isAdminOverride: true }),
      null,
      expect.anything(),
    );

    await service.publishFromDto(
      publishModelCostSchema.parse({ ...dto, audioInputPerMillionMicroUsd: null }),
      ModelCostSource.ADMIN_OVERRIDE,
      true,
    );
    expect(repository.publish).toHaveBeenLastCalledWith(
      expect.objectContaining({ audioInputPerMillionMicroUsd: null }),
      null,
      expect.anything(),
    );
  });
  // auth-service caches a provider rate for 300 s while reserving PAYG credit.
  // Without this event an administrator correcting a wrong price would keep
  // mis-billing users for the rest of that TTL.
  describe('ROUTING_MODEL_COST_PUBLISHED', () => {
    it('publishes provider, modelKey and version when a price is published', async () => {
      await service.publish(syncInput({ source: ModelCostSource.ADMIN_OVERRIDE }));

      expect(rabbitMQ.publish).toHaveBeenCalledWith(EventPattern.ROUTING_MODEL_COST_PUBLISHED, {
        provider: 'OPENAI',
        modelKey: 'gpt-4o',
        version: 4,
      });
    });

    // A rate is a margin input and a topic exchange is readable by any consumer
    // that binds the pattern. The consumer that needs the number re-reads it
    // over the authenticated internal route instead.
    it('never puts a rate on the wire', async () => {
      await service.publish(syncInput());

      const [, payload] = rabbitMQ.publish.mock.calls[0] as [unknown, Record<string, unknown>];
      expect(Object.keys(payload).sort()).toEqual(['modelKey', 'provider', 'version']);
    });

    it('publishes when applySyncedRates actually applies a change', async () => {
      repository.findActive.mockResolvedValue(null);

      await service.applySyncedRates(syncInput());

      expect(rabbitMQ.publish).toHaveBeenCalledWith(
        EventPattern.ROUTING_MODEL_COST_PUBLISHED,
        expect.objectContaining({ provider: 'OPENAI', modelKey: 'gpt-4o' }),
      );
    });

    // Both skip paths leave the stored price untouched, so neither may wake a
    // downstream cache. A nightly no-op sync must be silent.
    it('does not publish when a sync is skipped for an admin override', async () => {
      repository.findActive.mockResolvedValue(baseRecord({ isAdminOverride: true }));

      await service.applySyncedRates(syncInput());

      expect(rabbitMQ.publish).not.toHaveBeenCalled();
    });

    it('does not publish when synced rates are unchanged', async () => {
      repository.findActive.mockResolvedValue(baseRecord());

      await service.applySyncedRates(syncInput());

      expect(repository.touchVerified).toHaveBeenCalled();
      expect(rabbitMQ.publish).not.toHaveBeenCalled();
    });

    // The price is authoritative in Postgres the moment publish commits. A dead
    // broker must degrade to a 300 s staleness window, never fail the
    // administrator's repricing.
    it('still returns the new version when the broker throws', async () => {
      rabbitMQ.publish.mockRejectedValue(new Error('broker down'));

      await expect(service.publish(syncInput())).resolves.toBe(4);
    });

    it('publishes nothing when no broker is wired', async () => {
      const offline = new ModelCostService(repository as unknown as ModelCostRepository);

      await expect(offline.publish(syncInput())).resolves.toBe(4);
    });
  });
});

// Regression: a provider decorates its own model ids, and an exact-match lookup
// called a PRICED model unpriced. Gemini answers `models/gemini-2.5-flash-lite`
// while the price row is `gemini-2.5-flash-lite`, so AUTO routing picked a
// model the reservation then refused with PAYG_MODEL_UNPRICED — the wallet was
// full and the product still said no.
describe('ModelCostService — provider id decoration', () => {
  it('matches a Gemini models/ prefixed id against its unprefixed price row', async () => {
    const repository = {
      findActive: vi.fn(async (_provider: string, key: string) =>
        key === 'gemini-2.5-flash-lite'
          ? baseRecord({ provider: 'GEMINI', modelKey: 'gemini-2.5-flash-lite' })
          : null,
      ),
    } as unknown as ModelCostRepository;
    const service = new ModelCostService(repository);

    const snapshot = await service.getSnapshot('GEMINI', 'models/gemini-2.5-flash-lite');

    expect(snapshot.isPriced).toBe(true);
    // Exact match first, normalized second — never the other way round, or an
    // explicitly published decorated row would be shadowed.
    expect(repository.findActive).toHaveBeenNthCalledWith(
      1,
      'GEMINI',
      'models/gemini-2.5-flash-lite',
    );
    expect(repository.findActive).toHaveBeenNthCalledWith(2, 'GEMINI', 'gemini-2.5-flash-lite');
  });

  it('still reports a genuinely unknown model as unpriced', async () => {
    // The unpriced path reads LOCAL_COMPUTE_* to decide whether a LOCAL model is
    // genuinely free; a cloud provider never reaches that branch but the config
    // is still resolved.
    mockConfig('USER_OWNED', 0);
    const repository = {
      findActive: vi.fn(async () => null),
    } as unknown as ModelCostRepository;
    const service = new ModelCostService(repository);

    const snapshot = await service.getSnapshot('OPENAI', 'gpt-does-not-exist');

    expect(snapshot.isPriced).toBe(false);
  });
});

describe('ModelCostService.isAggregatorProvider — real connector ids', () => {
  it.each(['OPENROUTER', 'HUGGINGFACE', 'NVIDIANIM', 'HUGGING_FACE', 'NVIDIA_NIM', 'huggingface'])(
    '%s is a reseller, never priced at a stand-in rate',
    (provider) => {
      expect(ModelCostService.isAggregatorProvider(provider)).toBe(true);
    },
  );

  it.each(['GROQ', 'ANTHROPIC', 'GEMINI'])('%s is a first-party provider', (provider) => {
    expect(ModelCostService.isAggregatorProvider(provider)).toBe(false);
  });
});

describe('ModelCostService — unseeded media ids (fallback pricing)', () => {
  const fallbackConfig = (enabled: boolean): void => {
    vi.spyOn(AppConfig, 'get').mockReturnValue({
      LOCAL_COMPUTE_OWNERSHIP: 'USER_OWNED',
      LOCAL_COMPUTE_COST_PER_MILLION_MICRO_USD: 0,
      PAYG_FALLBACK_PRICING_ENABLED: enabled,
    } as unknown as ReturnType<typeof AppConfig.get>);
  };
  const row = (provider: string, modelKey: string, overrides: Record<string, unknown> = {}) =>
    baseRecord({
      provider,
      modelKey,
      activeKey: `${provider}:${modelKey}`,
      inputPerMillionMicroUsd: 0n,
      outputPerMillionMicroUsd: 0n,
      ...overrides,
    });
  const build = (rows: unknown[]): ModelCostService => {
    const repository = {
      findActive: vi.fn(async () => null),
      findActiveForProvider: vi.fn(async () => rows),
      findMostExpensiveForProvider: vi.fn(async () =>
        baseRecord({ provider: 'GROK', modelKey: 'grok-4' }),
      ),
    } as unknown as ModelCostRepository;
    return new ModelCostService(repository);
  };

  it('reads the price list once per provider, however many unpriced models one lookup has', async () => {
    fallbackConfig(true);
    const repository = {
      findActive: vi.fn(async () => null),
      findActiveForProvider: vi.fn(async () => [
        row('GROK', 'grok-imagine-image', { imagePerUnitMicroUsd: 20_000n }),
      ]),
      findMostExpensiveForProvider: vi.fn(async () =>
        baseRecord({ provider: 'GROK', modelKey: 'grok-4' }),
      ),
    };
    const service = new ModelCostService(repository as unknown as ModelCostRepository);
    const models = Array.from({ length: 40 }, (_, index) => ({
      provider: 'GROK',
      model:
        index % 2 === 0 ? `grok-made-up-${String(index)}` : `grok-imagine-image-${String(index)}`,
    }));

    const classes = await service.resolveCostClasses(models);

    expect(classes).toHaveLength(40);
    expect(repository.findMostExpensiveForProvider).toHaveBeenCalledTimes(1);
    expect(repository.findActiveForProvider).toHaveBeenCalledTimes(1);

    // A later lookup reads again: a price published meanwhile is used.
    await service.resolveCostClasses(models);
    expect(repository.findMostExpensiveForProvider).toHaveBeenCalledTimes(2);
  });

  it('prices an unknown image id at the dearest priced image sibling, not the chat token rate', async () => {
    fallbackConfig(true);
    const service = build([
      row('GROK', 'grok-imagine-image', { imagePerUnitMicroUsd: 20_000n }),
      row('GROK', 'grok-imagine-image-2.0', { imagePerUnitMicroUsd: 40_000n }),
      row('GROK', 'grok-imagine-video', { videoPerUnitMicroUsd: 50_000n }),
    ]);

    const snapshot = await service.getSnapshot('GROK', 'grok-imagine-image-ultra');

    expect(snapshot).toMatchObject({
      isPriced: true,
      isFallbackRate: true,
      model: 'grok-imagine-image-ultra',
    });
    expect(snapshot.imagePerUnitMicroUsd).toBe(40_000);
  });

  it('prices an unknown video id at the dearest video sibling per second', async () => {
    fallbackConfig(true);
    const service = build([
      row('GEMINI', 'veo-3.1-fast-generate-preview', { videoPerUnitMicroUsd: 100_000n }),
      row('GEMINI', 'veo-3.1-generate-preview', { videoPerUnitMicroUsd: 400_000n }),
    ]);

    const snapshot = await service.getSnapshot('GEMINI', 'veo-4-generate-preview');

    expect(snapshot.isPriced).toBe(true);
    expect(snapshot.videoPerUnitMicroUsd).toBe(400_000);
  });

  it('keeps music and speech families apart', async () => {
    fallbackConfig(true);
    const service = build([
      row('GEMINI', 'lyria-3-pro-preview', { imagePerUnitMicroUsd: 80_000n }),
      row('GEMINI', 'gemini-2.5-flash-preview-tts', {
        inputPerMillionMicroUsd: 500_000n,
        outputPerMillionMicroUsd: 10_000_000n,
      }),
    ]);

    const song = await service.getSnapshot('GEMINI', 'lyria-4');
    const speech = await service.getSnapshot('GEMINI', 'gemini-4-flash-tts');

    expect(song.imagePerUnitMicroUsd).toBe(80_000);
    expect(speech.outputPerMillionMicroUsd).toBe(10_000_000);
  });

  it('leaves a media id with NO priced sibling UNPRICED (PAYG_MODEL_UNPRICED), never a chat rate', async () => {
    fallbackConfig(true);
    const service = build([row('GROK', 'grok-imagine-image', { imagePerUnitMicroUsd: 20_000n })]);

    const snapshot = await service.getSnapshot('GROK', 'grok-imagine-video-9');

    expect(snapshot.isPriced).toBe(false);
  });

  it('leaves an unknown media id UNPRICED when fallback pricing is switched off', async () => {
    fallbackConfig(false);
    const service = build([row('GROK', 'grok-imagine-image', { imagePerUnitMicroUsd: 20_000n })]);

    expect((await service.getSnapshot('GROK', 'grok-imagine-image-ultra')).isPriced).toBe(false);
  });
});
