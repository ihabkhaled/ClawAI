import { type Mock, vi } from 'vitest';
import { RoutingService } from '../services/routing.service';
import { type RoutingPoliciesRepository } from '../repositories/routing-policies.repository';
import { type RoutingDecisionsRepository } from '../repositories/routing-decisions.repository';
import { type RoutingManager } from '../managers/routing.manager';
import { type ReplayManager } from '../managers/replay.manager';
import { type RabbitMQService } from '@claw/shared-rabbitmq';
import { EventPattern } from '@claw/shared-types';
import { EntityNotFoundException } from '../../../common/errors';
import { httpRequest } from '../../../common/utilities';
import { RoutingMode } from '../../../generated/prisma';

vi.mock('../../../common/utilities', async () => ({
  ...(await vi.importActual('../../../common/utilities')),
  httpRequest: vi.fn(),
}));

const httpRequestMock = vi.mocked(httpRequest);

// Connector-health hydration reads AppConfig for the connector service URL, and
// AppConfig validates the whole environment on first access. Jest runs with no
// env file, so without these the very first hydration throws
// "Invalid environment configuration" and the health cache silently stays empty.
// Only the four required keys are needed; every service URL has a default.
process.env['ROUTING_DATABASE_URL'] = 'postgresql://user:pass@localhost:5444/claw_routing';
process.env['REDIS_URL'] = 'redis://localhost:6379';
process.env['RABBITMQ_URL'] = 'amqp://localhost:5672';
process.env['JWT_SECRET'] = 'test-jwt-secret-value-at-least-32-characters-long';

const mockPolicy = {
  id: 'policy-1',
  name: 'Default Auto',
  routingMode: RoutingMode.AUTO,
  priority: 0,
  isActive: true,
  config: {},
  createdAt: new Date(),
  updatedAt: new Date(),
};

const mockDecision = {
  id: 'decision-1',
  messageId: 'msg-1',
  threadId: 'thread-1',
  selectedProvider: 'anthropic',
  selectedModel: 'claude-sonnet-4',
  routingMode: RoutingMode.AUTO,
  confidence: 0.75,
  reasonTags: ['auto'],
  privacyClass: 'cloud',
  costClass: 'medium',
  fallbackProvider: null,
  fallbackModel: null,
  createdAt: new Date(),
};

const mockPoliciesRepo = (): {
  create: Mock;
  findById: Mock;
  findAll: Mock;
  countAll: Mock;
  findActivePolicies: Mock;
  update: Mock;
  delete: Mock;
} => ({
  create: vi.fn().mockResolvedValue(mockPolicy),
  findById: vi.fn().mockResolvedValue(mockPolicy),
  findAll: vi.fn().mockResolvedValue([mockPolicy]),
  countAll: vi.fn().mockResolvedValue(1),
  findActivePolicies: vi.fn().mockResolvedValue([mockPolicy]),
  update: vi.fn().mockResolvedValue({ ...mockPolicy, name: 'Updated' }),
  delete: vi.fn().mockResolvedValue(mockPolicy),
});

const mockDecisionsRepo = (): Record<string, Mock> => ({
  create: vi.fn().mockResolvedValue(mockDecision),
  findById: vi.fn().mockResolvedValue(mockDecision),
  findByThreadId: vi.fn().mockResolvedValue([mockDecision]),
  countByThreadId: vi.fn().mockResolvedValue(1),
});

const mockRoutingManager = (): Partial<Record<keyof RoutingManager, Mock>> => ({
  evaluateRoute: vi.fn().mockResolvedValue({
    selectedProvider: 'anthropic',
    selectedModel: 'claude-sonnet-4',
    routingMode: RoutingMode.AUTO,
    confidence: 0.75,
    reasonTags: ['auto'],
    privacyClass: 'cloud',
    costClass: 'medium',
    fallbackChain: [],
  }),
  buildFallbackChain: vi.fn().mockReturnValue([]),
});

const mockReplayManager = (): Partial<Record<keyof ReplayManager, Mock>> => ({
  replayDecisions: vi.fn().mockResolvedValue({
    totalReplayed: 1,
    changed: 1,
    unchanged: 0,
    averageConfidenceOld: 0.75,
    averageConfidenceNew: 0.85,
    results: [
      {
        originalDecision: {
          selectedProvider: 'anthropic',
          selectedModel: 'claude-sonnet-4',
          confidence: 0.75,
          reasonTags: ['auto'],
          costClass: 'medium',
        },
        replayDecision: {
          selectedProvider: 'openai',
          selectedModel: 'gpt-4o',
          confidence: 0.85,
          reasonTags: ['auto', 'category_match'],
          costClass: 'medium',
          detectedCategory: 'coding',
          estimatedCostPer1M: 5,
          latencySlaMs: 3000,
        },
        changed: true,
        improvementScore: 1,
      },
    ],
  }),
});

const mockRabbitMQ = (): { publish: Mock; subscribe: Mock } => ({
  publish: vi.fn().mockResolvedValue(void 0),
  subscribe: vi.fn().mockResolvedValue(void 0),
});

const mockRouterEducationManager = (): Record<string, Mock> => ({
  calibrateDecision: vi.fn().mockImplementation(async (decision) => ({ decision, changed: false })),
  ingestExecutionOutcome: vi.fn().mockResolvedValue(void 0),
  ingestFeedbackSignal: vi.fn().mockResolvedValue(void 0),
  getLatestSnapshot: vi.fn().mockResolvedValue(null),
  listModelProfiles: vi.fn().mockResolvedValue([]),
  listTopicProfiles: vi.fn().mockResolvedValue([]),
});

describe('RoutingService', () => {
  let service: RoutingService;
  let policiesRepo: ReturnType<typeof mockPoliciesRepo>;
  let decisionsRepo: ReturnType<typeof mockDecisionsRepo>;
  let routingManager: ReturnType<typeof mockRoutingManager>;
  let replayMgr: ReturnType<typeof mockReplayManager>;
  let rabbitMQ: ReturnType<typeof mockRabbitMQ>;
  let routerEducationManager: ReturnType<typeof mockRouterEducationManager>;
  let liveWorkflowSelector: { selectWorkflow: Mock };

  beforeEach(() => {
    httpRequestMock.mockResolvedValue({ ok: true, status: 200, data: { connectors: [] } });
    policiesRepo = mockPoliciesRepo();
    decisionsRepo = mockDecisionsRepo();
    routingManager = mockRoutingManager();
    replayMgr = mockReplayManager();
    rabbitMQ = mockRabbitMQ();
    routerEducationManager = mockRouterEducationManager();
    liveWorkflowSelector = {
      selectWorkflow: vi.fn().mockReturnValue({
        kind: 'DIRECT_LLM',
        reason: 'default_direct',
        alternatives: [],
      }),
    };
    const promptBuilder = {
      invalidateCache: vi.fn(),
      fetchInstalledModels: vi.fn().mockResolvedValue([]),
      getInstalledModels: vi.fn().mockResolvedValue([]),
    };
    service = new RoutingService(
      policiesRepo as unknown as RoutingPoliciesRepository,
      decisionsRepo as unknown as RoutingDecisionsRepository,
      routingManager as unknown as RoutingManager,
      replayMgr as unknown as ReplayManager,
      // RouterShadowEvaluationManager (V4 Learning Evolution); not exercised here.
      {} as any,
      {} as any,
      routerEducationManager as any,
      rabbitMQ as unknown as RabbitMQService,
      promptBuilder as any,
      { isFrontierAvailable: () => false } as any,
      // Phase 2 — SemanticIntentAnalyzerManager; not exercised here.
      { analyze: vi.fn() } as any,
      // Phase 4 — AIRoutePlannerManager; not exercised here.
      { plan: vi.fn() } as any,
      // Phase 6 — LiveWorkflowSelectorManager. selectWorkflow returns the
      // canonical DIRECT_LLM selection so any downstream code that checks
      // the workflow gets a sane default in tests that don't care.
      liveWorkflowSelector as any,
      // RouterModelRegistryRepository — the execution catalog the planner now
      // reasons over. Empty here: these tests do not exercise the AI planner, and
      // an empty catalog exercises the documented degraded path.
      { findExecutionCandidates: vi.fn().mockResolvedValue([]) } as never,
    );
  });

  it('hydrates cloud connector health after subscribing on startup', async () => {
    httpRequestMock.mockResolvedValue({
      ok: true,
      status: 200,
      data: {
        connectors: [
          { provider: 'OPENAI', status: 'HEALTHY' },
          { provider: 'GEMINI', status: 'UNHEALTHY' },
        ],
      },
    });

    await service.onModuleInit();
    await service.evaluateRoute({ messageContent: 'hello' });

    expect(routingManager.evaluateRoute).toHaveBeenLastCalledWith(
      expect.objectContaining({ connectorHealth: { OPENAI: true, GEMINI: false } }),
    );
  });

  describe('createPolicy', () => {
    it('should create a routing policy', async () => {
      const result = await service.createPolicy({
        name: 'Default Auto',
        routingMode: RoutingMode.AUTO,
        priority: 0,
        config: {},
      });

      expect(result.id).toBe('policy-1');
      expect(policiesRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({ name: 'Default Auto' }),
      );
    });
  });

  describe('getPolicies', () => {
    it('should return paginated policies', async () => {
      const result = await service.getPolicies({ page: 1, limit: 20 });

      expect(result.data).toHaveLength(1);
      expect(result.meta.total).toBe(1);
    });

    it('should pass routing mode filter', async () => {
      await service.getPolicies({
        page: 1,
        limit: 20,
        routingMode: RoutingMode.AUTO,
      });

      expect(policiesRepo.findAll).toHaveBeenCalledWith(
        expect.objectContaining({ routingMode: RoutingMode.AUTO }),
        1,
        20,
      );
    });
  });

  describe('getPolicy', () => {
    it('should return policy by id', async () => {
      const result = await service.getPolicy('policy-1');

      expect(result.id).toBe('policy-1');
    });

    it('should throw EntityNotFoundException when not found', async () => {
      policiesRepo.findById.mockResolvedValue(null);

      await expect(service.getPolicy('nonexistent')).rejects.toThrow(EntityNotFoundException);
    });
  });

  describe('updatePolicy', () => {
    it('should update policy', async () => {
      const result = await service.updatePolicy('policy-1', { name: 'Updated' });

      expect(result.name).toBe('Updated');
      expect(policiesRepo.update).toHaveBeenCalledWith('policy-1', { name: 'Updated' });
    });

    it('should throw EntityNotFoundException when not found', async () => {
      policiesRepo.findById.mockResolvedValue(null);

      await expect(service.updatePolicy('nonexistent', { name: 'Updated' })).rejects.toThrow(
        EntityNotFoundException,
      );
    });
  });

  describe('deletePolicy', () => {
    it('should delete policy', async () => {
      const result = await service.deletePolicy('policy-1');

      expect(result.id).toBe('policy-1');
      expect(policiesRepo.delete).toHaveBeenCalledWith('policy-1');
    });
  });

  describe('evaluateRoute', () => {
    it('should evaluate route and return decision', async () => {
      const result = await service.evaluateRoute({
        messageContent: 'Hello world',
      });

      expect(result.selectedProvider).toBe('anthropic');
      expect(result.routingMode).toBe(RoutingMode.AUTO);
      expect(routingManager.evaluateRoute).toHaveBeenCalled();
      expect(routerEducationManager.calibrateDecision).toHaveBeenCalled();
    });

    it('should pass routing mode to manager', async () => {
      await service.evaluateRoute({
        messageContent: 'Hello',
        routingMode: RoutingMode.LOCAL_ONLY,
      });

      expect(routingManager.evaluateRoute).toHaveBeenCalledWith(
        expect.objectContaining({ userMode: RoutingMode.LOCAL_ONLY }),
      );
    });
  });

  describe('getDecisions', () => {
    it('should return paginated decisions for thread', async () => {
      const result = await service.getDecisions('thread-1', 1, 20);

      expect(result.data).toHaveLength(1);
      expect(result.meta.total).toBe(1);
      expect(decisionsRepo.findByThreadId).toHaveBeenCalledWith('thread-1', 1, 20);
    });
  });

  describe('replayRouting', () => {
    it('should delegate to replay manager and return batch result', async () => {
      const dto = { limit: 10, saveRun: false as const };
      const result = await service.replayRouting(dto);

      expect(result.totalReplayed).toBe(1);
      expect(result.changed).toBe(1);
      expect(result.unchanged).toBe(0);
      expect(result.averageConfidenceOld).toBe(0.75);
      expect(result.averageConfidenceNew).toBe(0.85);
      expect(result.results).toHaveLength(1);
      expect(replayMgr.replayDecisions).toHaveBeenCalledWith(dto);
    });

    it('should pass filters to replay manager', async () => {
      const dto = {
        threadId: 'thread-1',
        routingMode: 'AUTO',
        startDate: '2026-01-01',
        endDate: '2026-12-31',
        limit: 25,
        saveRun: false as const,
      };
      await service.replayRouting(dto);

      expect(replayMgr.replayDecisions).toHaveBeenCalledWith(dto);
    });
  });

  describe('event subscriptions', () => {
    it('should subscribe to events on module init', async () => {
      await service.onModuleInit();

      expect(rabbitMQ.subscribe).toHaveBeenCalledTimes(10);
    });

    it('marks a successfully synced provider as reachable', async () => {
      await service.onModuleInit();
      const syncCall = rabbitMQ.subscribe.mock.calls.find(
        ([pattern]) => pattern === EventPattern.CONNECTOR_SYNCED,
      );

      expect(syncCall).toBeDefined();
      const handler = syncCall?.[1] as (data: unknown) => Promise<void>;
      await handler({ provider: 'openai' });
      await service.evaluateRoute({ messageContent: 'Hello' });

      expect(routingManager.evaluateRoute).toHaveBeenCalledWith(
        expect.objectContaining({ connectorHealth: { openai: true } }),
      );
    });

    it('passes the trusted Runtime V2 marker without keyword-classifying generated context', async () => {
      await service.onModuleInit();
      const messageCall = rabbitMQ.subscribe.mock.calls.find(
        ([pattern]) => pattern === EventPattern.MESSAGE_CREATED,
      );
      const handler = messageCall?.[1] as (data: unknown) => Promise<void>;
      const generatedPrompt = `Implement the code.\n${'const latest = state.current;\n'.repeat(3_500)}`;

      await handler({
        messageId: 'message-runtime-v2',
        threadId: 'thread-runtime-v2',
        content: generatedPrompt,
        runtimeV2: true,
        routingMode: RoutingMode.MANUAL_MODEL,
        forcedProvider: 'OLLAMA',
        forcedModel: 'kimi-k2.7-code',
      });

      expect(liveWorkflowSelector.selectWorkflow).toHaveBeenCalledWith(
        expect.objectContaining({ message: generatedPrompt, runtimeV2: true }),
      );
      // The manager needs it too: an agent run must never become a file job.
      expect(routingManager.evaluateRoute).toHaveBeenCalledWith(
        expect.objectContaining({ runtimeV2: true }),
      );
    });

    it('records the sender on the stored decision so account deletion can wipe it', async () => {
      await service.onModuleInit();
      const messageCall = rabbitMQ.subscribe.mock.calls.find(
        ([pattern]) => pattern === EventPattern.MESSAGE_CREATED,
      );
      const handler = messageCall?.[1] as (data: unknown) => Promise<void>;

      await handler({
        messageId: 'message-1',
        threadId: 'thread-1',
        content: 'Hello',
        userId: 'user-7',
      });
      expect(decisionsRepo.create).toHaveBeenLastCalledWith(
        expect.objectContaining({ threadId: 'thread-1', userId: 'user-7' }),
      );

      decisionsRepo.create?.mockClear();
      await handler({ messageId: 'message-2', threadId: 'thread-2', content: 'Hello' });
      const stored = decisionsRepo.create?.mock.calls[0]?.[0] as Record<string, unknown>;
      expect('userId' in stored).toBe(false);
    });

    describe('the free plan price limit (ADR-162)', () => {
      const AUTO_DECISION = {
        selectedProvider: 'ANTHROPIC',
        selectedModel: 'claude-opus-5-5',
        routingMode: RoutingMode.AUTO,
        confidence: 0.8,
        reasonTags: ['auto'],
        privacyClass: 'cloud',
        costClass: 'ultra',
        fallbackChain: [
          { provider: 'GEMINI', model: 'models/gemini-2.5-flash' },
          { provider: 'OLLAMA', model: 'glm-5.2' },
        ],
      };

      const buildWithPrices = (isAbove: (provider: string, model: string) => boolean) => {
        const buildChecker = vi.fn().mockResolvedValue(isAbove);
        const priced = new RoutingService(
          policiesRepo as unknown as RoutingPoliciesRepository,
          decisionsRepo as unknown as RoutingDecisionsRepository,
          routingManager as unknown as RoutingManager,
          replayMgr as unknown as ReplayManager,
          {} as any,
          {} as any,
          routerEducationManager as any,
          rabbitMQ as unknown as RabbitMQService,
          {
            invalidateCache: vi.fn(),
            fetchInstalledModels: vi.fn(),
            getInstalledModels: vi.fn(),
          } as any,
          { isFrontierAvailable: () => false } as any,
          { analyze: vi.fn() } as any,
          { plan: vi.fn() } as any,
          liveWorkflowSelector as any,
          { findExecutionCandidates: vi.fn().mockResolvedValue([]) } as never,
          undefined,
          { buildChecker } as never,
        );
        return { priced, buildChecker };
      };

      const handlerOf = async (target: RoutingService) => {
        await target.onModuleInit();
        const call = rabbitMQ.subscribe.mock.calls.find(
          ([pattern]) => pattern === EventPattern.MESSAGE_CREATED,
        );
        return call?.[1] as (data: unknown) => Promise<void>;
      };

      const publishedDecision = () =>
        rabbitMQ.publish.mock.calls.find(
          ([pattern]) => pattern === EventPattern.MESSAGE_ROUTED,
        )?.[1];

      it('swaps a dear AUTO pick for the first fallback the plan covers', async () => {
        routingManager.evaluateRoute?.mockResolvedValueOnce(AUTO_DECISION);
        const { priced, buildChecker } = buildWithPrices((provider) => provider === 'ANTHROPIC');
        const handler = await handlerOf(priced);

        await handler({
          messageId: 'm-free',
          threadId: 't-free',
          content: 'explain vector search',
          routingMode: RoutingMode.AUTO,
          modelAccessMode: 'ALLOW_ALL',
          freeModelPriceCap: 5_000_000,
        });

        expect(buildChecker).toHaveBeenCalledWith(5_000_000);
        expect(publishedDecision()).toMatchObject({
          selectedProvider: 'GEMINI',
          selectedModel: 'models/gemini-2.5-flash',
        });
      });

      it('never swaps a model the user picked', async () => {
        routingManager.evaluateRoute?.mockResolvedValueOnce({
          ...AUTO_DECISION,
          routingMode: RoutingMode.MANUAL_MODEL,
        });
        const { priced, buildChecker } = buildWithPrices((provider) => provider === 'ANTHROPIC');
        const handler = await handlerOf(priced);

        await handler({
          messageId: 'm-picked',
          threadId: 't-picked',
          content: 'explain vector search',
          routingMode: RoutingMode.MANUAL_MODEL,
          forcedProvider: 'ANTHROPIC',
          forcedModel: 'claude-opus-5-5',
          modelAccessMode: 'ALLOW_ALL',
          freeModelPriceCap: 5_000_000,
        });

        expect(buildChecker).not.toHaveBeenCalled();
        expect(publishedDecision()).toMatchObject({ selectedProvider: 'ANTHROPIC' });
      });

      it.each([
        ['absent', undefined],
        ['null', null],
        ['negative', -1],
        ['a string', '5000000'],
      ])('applies no limit when the cap is %s', async (_label, cap) => {
        routingManager.evaluateRoute?.mockResolvedValueOnce(AUTO_DECISION);
        const { priced, buildChecker } = buildWithPrices(() => true);
        const handler = await handlerOf(priced);

        await handler({
          messageId: 'm-nocap',
          threadId: 't-nocap',
          content: 'explain vector search',
          routingMode: RoutingMode.AUTO,
          modelAccessMode: 'ALLOW_ALL',
          freeModelPriceCap: cap,
        });

        expect(buildChecker).not.toHaveBeenCalled();
        expect(publishedDecision()).toMatchObject({ selectedProvider: 'ANTHROPIC' });
      });

      it('hands the cap to the router so its candidates are limited too', async () => {
        const { priced } = buildWithPrices(() => false);
        const handler = await handlerOf(priced);

        await handler({
          messageId: 'm-ctx',
          threadId: 't-ctx',
          content: 'explain vector search',
          routingMode: RoutingMode.AUTO,
          modelAccessMode: 'ALLOW_ALL',
          freeModelPriceCap: 5_000_000,
        });

        expect(routingManager.evaluateRoute).toHaveBeenCalledWith(
          expect.objectContaining({ freeModelPriceCap: 5_000_000 }),
        );
      });
    });

    describe('the stamp of the request travels on message.routed (F3)', () => {
      const created = {
        messageId: 'message-send',
        threadId: 'thread-send',
        content: 'send the weekly report',
        routingMode: RoutingMode.MANUAL_MODEL,
        forcedProvider: 'GEMINI',
        forcedModel: 'models/gemini-2.5-flash',
        modelAccessMode: 'ALLOW_ALL',
      };
      const routedEvents = () =>
        rabbitMQ.publish.mock.calls
          .filter(([pattern]) => pattern === EventPattern.MESSAGE_ROUTED)
          .map(([, body]) => body as Record<string, unknown>);

      const handler = async () => {
        routingManager.evaluateRoute?.mockResolvedValue({
          selectedProvider: 'GEMINI',
          selectedModel: 'models/gemini-2.5-flash',
          routingMode: RoutingMode.MANUAL_MODEL,
          confidence: 1,
          reasonTags: ['user_forced'],
          privacyClass: 'cloud',
          costClass: 'medium',
          fallbackChain: [],
        });
        await service.onModuleInit();
        const call = rabbitMQ.subscribe.mock.calls.find(
          ([pattern]) => pattern === EventPattern.MESSAGE_CREATED,
        );
        return call?.[1] as (data: unknown) => Promise<void>;
      };

      it('a redelivered message.created is routed with the same request stamp', async () => {
        const handle = await handler();
        const sent = { ...created, timestamp: '2026-12-23T10:00:00.000Z' };

        await handle(sent);
        await new Promise((resolve) => setTimeout(resolve, 5));
        await handle(sent);

        const [first, second] = routedEvents();
        expect(first?.['requestedAt']).toBe('2026-12-23T10:00:00.000Z');
        expect(second?.['requestedAt']).toBe(first?.['requestedAt']);
      });

      it('a Regenerate or an edit (a new message.created, a new stamp) is a new stamp', async () => {
        const handle = await handler();

        await handle({ ...created, timestamp: '2026-12-23T10:00:00.000Z' });
        await handle({ ...created, regenerate: true, timestamp: '2026-12-23T10:05:00.000Z' });

        const [first, second] = routedEvents();
        expect(first?.['requestedAt']).not.toBe(second?.['requestedAt']);
      });

      it('an older publisher without a stamp leaves it out (chat-service then falls back)', async () => {
        const handle = await handler();
        await handle(created);
        expect(routedEvents()[0]).not.toHaveProperty('requestedAt');
      });
    });

    it('publishes the preferred file writer of a manual file request (F6)', async () => {
      routingManager.evaluateRoute?.mockResolvedValueOnce({
        selectedProvider: 'FILE_GENERATION',
        selectedModel: 'auto',
        routingMode: RoutingMode.MANUAL_MODEL,
        confidence: 1,
        reasonTags: ['user_forced', 'file_generation'],
        privacyClass: 'cloud',
        costClass: 'medium',
        fallbackChain: [],
        fileWriter: { provider: 'GEMINI', model: 'models/gemini-2.5-flash' },
      });
      await service.onModuleInit();
      const messageCall = rabbitMQ.subscribe.mock.calls.find(
        ([pattern]) => pattern === EventPattern.MESSAGE_CREATED,
      );
      const handler = messageCall?.[1] as (data: unknown) => Promise<void>;

      await handler({
        messageId: 'message-file',
        threadId: 'thread-file',
        content: 'make me an excel of monthly expenses',
        routingMode: RoutingMode.MANUAL_MODEL,
        forcedProvider: 'GEMINI',
        forcedModel: 'models/gemini-2.5-flash',
        modelAccessMode: 'ALLOW_ALL',
      });

      expect(rabbitMQ.publish).toHaveBeenCalledWith(
        EventPattern.MESSAGE_ROUTED,
        expect.objectContaining({
          selectedProvider: 'FILE_GENERATION',
          fileWriter: { provider: 'GEMINI', model: 'models/gemini-2.5-flash' },
        }),
      );
    });
  });
});
