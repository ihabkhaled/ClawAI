import { type Mock, vi } from 'vitest';
import { AppConfig } from '../app/config/app.config';
import { CompareJudgeState, CompareJudgeVerdictStatus } from '../common/enums';
import { ParallelExecutionManager } from '../modules/chat-messages/managers/parallel-execution.manager';
import type {
  ParallelModelResponse,
  ParallelModelTarget,
} from '../modules/chat-messages/types/parallel.types';
import type { AssembledContext } from '../modules/chat-messages/types/context.types';
import { PROVIDER_REQUEST_FAILED_MESSAGE } from '../modules/chat-messages/constants/provider-credit.constants';
import {
  disabledCrossThreadResult,
  emptyConversationManifest,
  fallbackModelTokenBudget,
} from '../modules/chat-messages/utilities/assembled-context.utility';

vi.spyOn(AppConfig, 'get').mockReturnValue({
  CHAT_DATABASE_URL: 'postgresql://test:test@localhost:5432/test',
  REDIS_URL: 'redis://localhost:6379',
  RABBITMQ_URL: 'amqp://localhost:5672',
  JWT_SECRET: 'a'.repeat(32),
  OLLAMA_SERVICE_URL: 'http://localhost:4008',
  CONNECTOR_SERVICE_URL: 'http://localhost:4003',
  MEMORY_SERVICE_URL: 'http://localhost:4005',
  FILE_SERVICE_URL: 'http://localhost:4006',
  IMAGE_SERVICE_URL: 'http://localhost:4012',
  FILE_GENERATION_SERVICE_URL: 'http://localhost:4013',
  OLLAMA_GENERATE_TIMEOUT_MS: 300_000,
  CHAT_PORT: 4002,
} as any);

describe('ParallelExecutionManager', () => {
  let manager: ParallelExecutionManager;

  // streamModelForLane delegates to callProvider so test setups that mock
  // callProvider drive both the buffered + streaming code paths uniformly.
  // (ParallelExecutionManager now picks the streaming entry for streamable
  // providers; the buffered callProvider remains the fallback.) Explicit type
  // annotation breaks the self-referential implicit-any inference.
  const mockChatExecutionManager: {
    callProvider: Mock;
    streamModelForLane: Mock;
    reserveCompareLane: Mock;
    releaseCompareLane: Mock;
  } = {
    callProvider: vi.fn(),
    streamModelForLane: vi.fn(),
    // Compare funds every lane BEFORE any provider call, so a run that cannot
    // pay for all N is refused whole rather than returning error columns the
    // user still paid for. These suites test fan-out, not metering, so the
    // lanes come back unmetered.
    reserveCompareLane: vi.fn(),
    releaseCompareLane: vi.fn(),
  };
  mockChatExecutionManager.streamModelForLane.mockImplementation((...args: unknown[]) =>
    mockChatExecutionManager.callProvider(...args),
  );

  // The gateway now owns what these managers used to assemble by hand. It
  // delegates to the same assembler mock so existing context assertions still
  // describe what the mode sends.
  const mockChatContextGateway = {
    withSearchLinks: vi.fn(async (request: { context: unknown }) => request.context),
    build: vi.fn(async () => ({
      context: await mockContextAssemblyManager.assemble(),
      thread: await mockChatThreadsRepository.findById(),
      threadSettings: undefined,
      messages: [],
      fileIds: [],
      latestUserMetadata: null,
    })),
  };

  const mockContextAssemblyManager = {
    assemble: vi.fn(),
  };

  // ADR-116 — Compare's judge is ONE comparative call per run.
  const mockCompareJudgeManager = {
    judge: vi.fn(),
  };

  const mockChatMessagesRepository = {
    create: vi.fn(),
    findRecentByThreadId: vi.fn(),
  };

  const mockChatThreadsRepository = {
    findById: vi.fn(),
  };

  const mockChatStreamService = {
    emitRequestAccepted: vi.fn(),
    emitProgressStage: vi.fn(),
    emitCompletion: vi.fn(),
    emitError: vi.fn(),
  };

  // Default to a no-op enricher that returns the original mode + empty
  // evidence so existing tests stay assertion-equivalent (compare path is
  // unchanged when researchMode is NONE / undefined).
  const mockResearchEnricherManager = {
    enrich: vi.fn().mockResolvedValue({ evidence: '', sources: [], mode: 'NONE' }),
  };

  // Slice D — FileDeliveryRecordService dual-write. No-op mock keeps the
  // existing parallel-execution assertions intact while satisfying the
  // updated constructor signature.
  const mockFileDeliveryRecordService = {
    recordDeliveries: vi.fn().mockImplementation(async () => {}),
    getDeliveriesForMessage: vi.fn().mockResolvedValue([]),
  };

  const mockContext: AssembledContext = {
    userId: 'user-1',
    systemPrompt: null,
    threadMessages: [],
    memories: [],
    contextPackItems: [],
    fileContents: [],
    workspaceCitations: [],
    tokenBudget: 4096,
    modelBudget: fallbackModelTokenBudget(),
    conversationManifest: emptyConversationManifest(),
    crossThread: disabledCrossThreadResult(),
    researchEvidence: [],
    researchRunId: null,
    researchWarnings: [],
    researchRequested: false,
    researchToolsUsed: [],
  };

  const sampleModels: ParallelModelTarget[] = [
    { provider: 'ANTHROPIC', model: 'claude-sonnet-4' },
    { provider: 'GEMINI', model: 'gemini-2.5-flash' },
  ];
  const disabledJudgeConfig = { enabled: false, model: null };
  const disabledCriticConfig = { enabled: false, model: null };

  beforeEach(() => {
    vi.clearAllMocks();
    // `clearAllMocks` drains call history but NOT the `mockResolvedValueOnce`
    // queue. `executeAllModels` queues one response per lane and can now stop
    // early — all lanes are funded before any provider call — so leftovers would
    // be read by the NEXT test instead of its own setup. That is why these
    // suites passed one at a time and failed together.
    mockChatExecutionManager.callProvider.mockReset();
    mockChatExecutionManager.reserveCompareLane.mockResolvedValue({
      metered: false,
      maxOutputTokens: 1_000_000,
      clamped: false,
      reservationId: null,
      heldMicroUsd: 0,
      availableAfterMicroUsd: 0,
      reason: 'NOT_PAYG',
    });
    mockChatExecutionManager.releaseCompareLane.mockResolvedValue(undefined);
    // Re-pin the lane delegation. It is declared at module scope, and every
    // lane now streams through `streamModelForLane`, so once the shared mock
    // state is cleared a test that sets up `callProvider` would be driving a
    // mock nothing forwards to — and would silently read whichever response the
    // PREVIOUS test left behind. Same reason the AppConfig fixture is re-pinned
    // in the chat-execution suite.
    mockChatExecutionManager.streamModelForLane.mockImplementation((...args: unknown[]) =>
      mockChatExecutionManager.callProvider(...args),
    );

    mockChatMessagesRepository.create.mockResolvedValue({ id: 'msg-user-1' });
    mockChatMessagesRepository.findRecentByThreadId.mockResolvedValue([]);
    mockChatThreadsRepository.findById.mockResolvedValue({
      id: 'thread-1',
      systemPrompt: null,
      temperature: null,
      maxTokens: null,
      contextPackIds: [],
    });
    mockContextAssemblyManager.assemble.mockResolvedValue(mockContext);

    manager = new ParallelExecutionManager(
      mockChatExecutionManager as any,
      mockChatContextGateway as any,
      mockCompareJudgeManager as any,
      mockChatMessagesRepository as any,
      mockChatStreamService as any,
      mockResearchEnricherManager as any,
      mockFileDeliveryRecordService as any,
    );
  });

  describe('executeParallel', () => {
    it('should create a user message and return response immediately', async () => {
      const result = await manager.executeParallel(
        'user-1',
        'thread-1',
        'Hello world',
        sampleModels,
        disabledJudgeConfig,
        disabledCriticConfig,
      );

      expect(mockChatMessagesRepository.create).toHaveBeenCalledWith({
        threadId: 'thread-1',
        role: 'USER',
        content: 'Hello world',
        metadata: {
          compareJudgeEnabled: false,
          compareJudgeModel: null,
        },
      });

      expect(result.messageId).toBe('msg-user-1');
      expect(result.threadId).toBe('thread-1');
      expect(result.prompt).toBe('Hello world');
    });

    it('should return empty responses initially', async () => {
      const result = await manager.executeParallel(
        'user-1',
        'thread-1',
        'Hello',
        sampleModels,
        disabledJudgeConfig,
        disabledCriticConfig,
      );

      expect(result.responses).toEqual([]);
      expect(result.totalLatencyMs).toBe(0);
      expect(result.completedCount).toBe(0);
      expect(result.failedCount).toBe(0);
    });

    it('should store fileIds in user message metadata when provided', async () => {
      await manager.executeParallel(
        'user-1',
        'thread-1',
        'Analyze this',
        sampleModels,
        disabledJudgeConfig,
        disabledCriticConfig,
        ['file-1', 'file-2'],
      );

      expect(mockChatMessagesRepository.create).toHaveBeenCalledWith(
        expect.objectContaining({
          metadata: {
            compareJudgeEnabled: false,
            compareJudgeModel: null,
            fileIds: ['file-1', 'file-2'],
          },
        }),
      );
    });
  });

  describe('executeAllModels', () => {
    it('should run multiple models in parallel and return all results', async () => {
      mockChatExecutionManager.callProvider
        .mockResolvedValueOnce({
          content: 'Response from Anthropic',
          provider: 'ANTHROPIC',
          model: 'claude-sonnet-4',
          latencyMs: 1500,
          inputTokens: 100,
          outputTokens: 200,
        })
        .mockResolvedValueOnce({
          content: 'Response from Gemini',
          provider: 'GEMINI',
          model: 'gemini-2.5-flash',
          latencyMs: 1000,
          inputTokens: 100,
          outputTokens: 150,
        });

      // Access private method via bracket notation (test pattern)
      const results: ParallelModelResponse[] = await (manager as any).executeAllModels(
        'user-1',
        sampleModels,
        mockContext,
        // threadSettings — these cases exercise fan-out, not per-thread config.
        undefined,
        disabledJudgeConfig,
        disabledCriticConfig,
        'group-1',
        'thread-1',
        // Lane holds. Empty = these lanes were not metered; `laneHolds.at(i)`
        // then yields undefined, the same as a run on a local model.
        [],
      );

      expect(results).toHaveLength(2);
      expect(results[0]!.status).toBe('completed');
      expect(results[0]!.content).toBe('Response from Anthropic');
      expect(results[1]!.status).toBe('completed');
      expect(results[1]!.content).toBe('Response from Gemini');
    });

    it('should return results for all models even if some fail', async () => {
      mockChatExecutionManager.callProvider
        .mockResolvedValueOnce({
          content: 'Success',
          provider: 'ANTHROPIC',
          model: 'claude-sonnet-4',
          latencyMs: 1500,
          inputTokens: 100,
          outputTokens: 200,
        })
        .mockRejectedValueOnce(new Error('Provider timeout'));

      const results: ParallelModelResponse[] = await (manager as any).executeAllModels(
        'user-1',
        sampleModels,
        mockContext,
        // threadSettings — these cases exercise fan-out, not per-thread config.
        undefined,
        disabledJudgeConfig,
        disabledCriticConfig,
        'group-1',
        'thread-1',
        // Lane holds. Empty = these lanes were not metered; `laneHolds.at(i)`
        // then yields undefined, the same as a run on a local model.
        [],
      );

      expect(results).toHaveLength(2);
      expect(results[0]!.status).toBe('completed');
      expect(results[0]!.content).toBe('Success');
      expect(results[1]!.status).toBe('failed');
      expect(results[1]!.errorMessage).toBe('Provider timeout');
    });

    it('should handle all models failing', async () => {
      mockChatExecutionManager.callProvider
        .mockRejectedValueOnce(new Error('Timeout'))
        .mockRejectedValueOnce(new Error('Rate limited'));

      const results: ParallelModelResponse[] = await (manager as any).executeAllModels(
        'user-1',
        sampleModels,
        mockContext,
        // threadSettings — these cases exercise fan-out, not per-thread config.
        undefined,
        disabledJudgeConfig,
        disabledCriticConfig,
        'group-1',
        'thread-1',
        // Lane holds. Empty = these lanes were not metered; `laneHolds.at(i)`
        // then yields undefined, the same as a run on a local model.
        [],
      );

      expect(results).toHaveLength(2);
      expect(results[0]!.status).toBe('failed');
      expect(results[0]!.errorMessage).toBe('Timeout');
      expect(results[1]!.status).toBe('failed');
      expect(results[1]!.errorMessage).toBe('Rate limited');
    });

    it('should use provider and model from target for failed results', async () => {
      mockChatExecutionManager.callProvider.mockRejectedValue(new Error('fail'));

      const results: ParallelModelResponse[] = await (manager as any).executeAllModels(
        'user-1',
        sampleModels,
        mockContext,
        // threadSettings — these cases exercise fan-out, not per-thread config.
        undefined,
        disabledJudgeConfig,
        disabledCriticConfig,
        'group-1',
        'thread-1',
        // Lane holds. Empty = these lanes were not metered; `laneHolds.at(i)`
        // then yields undefined, the same as a run on a local model.
        [],
      );

      expect(results[0]!.provider).toBe('ANTHROPIC');
      expect(results[0]!.model).toBe('claude-sonnet-4');
      expect(results[1]!.provider).toBe('GEMINI');
      expect(results[1]!.model).toBe('gemini-2.5-flash');
    });
  });

  describe('comparative judge (ADR-116)', () => {
    const threeModels: ParallelModelTarget[] = [
      { provider: 'ANTHROPIC', model: 'claude-sonnet-4' },
      { provider: 'GEMINI', model: 'gemini-2.5-flash' },
      { provider: 'OPENAI', model: 'gpt-5' },
    ];
    const rankedVerdict = {
      version: 1,
      status: CompareJudgeVerdictStatus.RANKED,
      failureReason: null,
      judgeModel: 'OPENAI/gpt-5-mini',
      scale: { min: 0, max: 10 },
      lanes: [],
      winnerLaneIndex: 0,
      tiedLaneIndices: [],
      rationale: 'A beats B.',
      shuffle: { seed: 'group-1', order: [2, 0], labels: ['A', 'B'] },
      truncated: false,
      latencyMs: 10,
      usage: null,
      judgedAt: '2026-09-23T00:00:00.000Z',
    };

    const runJudged = async (): Promise<ParallelModelResponse[]> => {
      mockChatExecutionManager.callProvider
        .mockResolvedValueOnce({
          content: 'lane 0',
          provider: 'ANTHROPIC',
          model: 'claude-sonnet-4',
          latencyMs: 5,
        })
        .mockRejectedValueOnce(new Error('Rate limited'))
        .mockResolvedValueOnce({
          content: 'lane 2',
          provider: 'OPENAI',
          model: 'gpt-5',
          latencyMs: 7,
        });
      return (manager as any).executeAllModels(
        'user-1',
        threeModels,
        mockContext,
        undefined,
        { enabled: true, model: 'OPENAI:gpt-5-mini' },
        { enabled: false, model: null },
        'group-1',
        'thread-1',
        [],
        ['file-1'],
      );
    };

    beforeEach(() => {
      mockCompareJudgeManager.judge.mockResolvedValue(rankedVerdict);
    });

    it('asks the judge exactly once per run, with every completed lane and only those', async () => {
      await runJudged();

      expect(mockCompareJudgeManager.judge).toHaveBeenCalledTimes(1);
      const request = mockCompareJudgeManager.judge.mock.calls[0]![0];
      expect(request).toMatchObject({
        userId: 'user-1',
        threadId: 'thread-1',
        runId: 'group-1',
        judgeModel: 'OPENAI:gpt-5-mini',
        fileIds: ['file-1'],
      });
      expect(request.lanes.map((lane: { laneIndex: number }) => lane.laneIndex)).toEqual([0, 2]);
      // Three lane calls, zero per-lane judge calls on the provider path.
      expect(mockChatExecutionManager.callProvider).toHaveBeenCalledTimes(3);
    });

    it('stamps the same verdict on every lane, with its own index and badge state', async () => {
      const results = await runJudged();

      expect(results.map((r) => r.compareLaneIndex)).toEqual([0, 1, 2]);
      expect(results.every((r) => r.compareJudge === rankedVerdict)).toBe(true);
      expect(results.map((r) => r.judgeState)).toEqual([
        CompareJudgeState.RANKED,
        CompareJudgeState.SKIPPED,
        CompareJudgeState.RANKED,
      ]);
      expect(results.every((r) => r.judgeReview === null && r.judgeDialogAvailable === false)).toBe(
        true,
      );
    });

    it('marks every completed lane "judge unavailable" when the verdict is unavailable', async () => {
      mockCompareJudgeManager.judge.mockResolvedValue({
        ...rankedVerdict,
        status: CompareJudgeVerdictStatus.UNAVAILABLE,
        failureReason: 'parse_failed',
        winnerLaneIndex: null,
        rationale: null,
      });

      const results = await runJudged();

      expect(results[0]!.judgeState).toBe(CompareJudgeState.UNAVAILABLE);
      expect(results[0]!.judgeErrorState).toBe(CompareJudgeState.UNAVAILABLE);
      expect(results[1]!.judgeState).toBe(CompareJudgeState.SKIPPED);
    });

    it('never asks the judge when the judge is off', async () => {
      await (manager as any).executeAllModels(
        'user-1',
        sampleModels,
        mockContext,
        undefined,
        disabledJudgeConfig,
        disabledCriticConfig,
        'group-1',
        'thread-1',
        [],
      );
      expect(mockCompareJudgeManager.judge).not.toHaveBeenCalled();
    });

    it('persists the verdict and lane index on each assistant message', async () => {
      const results = await runJudged();
      await (manager as any).storeAssistantMessages('user-1', 'thread-1', 'group-1', results);

      const metadata = mockChatMessagesRepository.create.mock.calls.map(
        (call) => call[0].metadata as Record<string, unknown>,
      );
      expect(metadata.map((m) => m['compareLaneIndex'])).toEqual([0, 1, 2]);
      expect(metadata.every((m) => m['compareJudge'] === rankedVerdict)).toBe(true);
      expect(metadata[0]!['judgeState']).toBe(CompareJudgeState.RANKED);
    });
  });

  describe('executeSingleModel', () => {
    it('should return completed status with content on success', async () => {
      mockChatExecutionManager.callProvider.mockResolvedValue({
        content: 'Great answer',
        provider: 'ANTHROPIC',
        model: 'claude-sonnet-4',
        latencyMs: 800,
        inputTokens: 50,
        outputTokens: 100,
      });

      const target: ParallelModelTarget = { provider: 'ANTHROPIC', model: 'claude-sonnet-4' };
      const result: ParallelModelResponse = await (manager as any).executeSingleModel(
        target,
        mockContext,
      );

      expect(result.status).toBe('completed');
      expect(result.content).toBe('Great answer');
      expect(result.provider).toBe('ANTHROPIC');
      expect(result.model).toBe('claude-sonnet-4');
      expect(result.errorMessage).toBeNull();
    });

    it('should include token counts from LLM response', async () => {
      mockChatExecutionManager.callProvider.mockResolvedValue({
        content: 'Answer',
        provider: 'GEMINI',
        model: 'gemini-2.5-flash',
        latencyMs: 600,
        inputTokens: 75,
        outputTokens: 120,
      });

      const target: ParallelModelTarget = { provider: 'GEMINI', model: 'gemini-2.5-flash' };
      const result: ParallelModelResponse = await (manager as any).executeSingleModel(
        target,
        mockContext,
      );

      expect(result.inputTokens).toBe(75);
      expect(result.outputTokens).toBe(120);
    });

    it('should return failed status with error message on error', async () => {
      mockChatExecutionManager.callProvider.mockRejectedValue(new Error('Connection refused'));

      const target: ParallelModelTarget = { provider: 'ANTHROPIC', model: 'claude-sonnet-4' };
      const result: ParallelModelResponse = await (manager as any).executeSingleModel(
        target,
        mockContext,
      );

      expect(result.status).toBe('failed');
      expect(result.errorMessage).toBe('Connection refused');
      expect(result.content).toBe('');
      expect(result.provider).toBe('ANTHROPIC');
      expect(result.model).toBe('claude-sonnet-4');
    });

    it('should handle non-Error thrown values', async () => {
      mockChatExecutionManager.callProvider.mockRejectedValue('string error');

      const target: ParallelModelTarget = { provider: 'ANTHROPIC', model: 'claude-sonnet-4' };
      const result: ParallelModelResponse = await (manager as any).executeSingleModel(
        target,
        mockContext,
      );

      expect(result.status).toBe('failed');
      expect(result.errorMessage).toBe(PROVIDER_REQUEST_FAILED_MESSAGE);
    });

    it('never stores a provider JSON body or URL as the lane error (ADR-125)', async () => {
      mockChatExecutionManager.callProvider.mockRejectedValue(
        new Error(
          '{"error":{"message":"Provider returned error","code":429,"metadata":{"raw":"z-ai/glm-5.2:free is temporarily rate-limited upstream: https://openrouter.ai/settings/integrations"}}}',
        ),
      );
      const target: ParallelModelTarget = { provider: 'OPENROUTER', model: 'z-ai/glm-5.2:free' };
      const result: ParallelModelResponse = await (manager as any).executeSingleModel(
        target,
        mockContext,
      );
      expect(result.errorMessage).toBe(PROVIDER_REQUEST_FAILED_MESSAGE);
    });

    it('should measure latency even on failure', async () => {
      mockChatExecutionManager.callProvider.mockRejectedValue(new Error('fail'));

      const target: ParallelModelTarget = { provider: 'ANTHROPIC', model: 'claude-sonnet-4' };
      const result: ParallelModelResponse = await (manager as any).executeSingleModel(
        target,
        mockContext,
      );

      expect(result.latencyMs).toBeGreaterThanOrEqual(0);
    });

    it('should set null tokens for responses without token data', async () => {
      mockChatExecutionManager.callProvider.mockResolvedValue({
        content: 'Answer',
        provider: 'ANTHROPIC',
        model: 'claude-sonnet-4',
        latencyMs: 500,
        inputTokens: undefined,
        outputTokens: undefined,
      });

      const target: ParallelModelTarget = { provider: 'ANTHROPIC', model: 'claude-sonnet-4' };
      const result: ParallelModelResponse = await (manager as any).executeSingleModel(
        target,
        mockContext,
      );

      expect(result.inputTokens).toBeNull();
      expect(result.outputTokens).toBeNull();
    });
  });

  describe('storeAssistantMessages', () => {
    it('should create messages in DB with correct metadata', async () => {
      const responses: ParallelModelResponse[] = [
        {
          provider: 'ANTHROPIC',
          model: 'claude-sonnet-4',
          content: 'Anthropic response',
          latencyMs: 1500,
          inputTokens: 100,
          outputTokens: 200,
          status: 'completed',
          errorMessage: null,
        },
        {
          provider: 'GEMINI',
          model: 'gemini-2.5-flash',
          content: 'Gemini response',
          latencyMs: 1000,
          inputTokens: 80,
          outputTokens: 150,
          status: 'completed',
          errorMessage: null,
        },
      ];

      await (manager as any).storeAssistantMessages('user-1', 'thread-1', 'group-1', responses);

      expect(mockChatMessagesRepository.create).toHaveBeenCalledTimes(2);

      expect(mockChatMessagesRepository.create).toHaveBeenCalledWith(
        expect.objectContaining({
          threadId: 'thread-1',
          role: 'ASSISTANT',
          content: 'Anthropic response',
          provider: 'ANTHROPIC',
          model: 'claude-sonnet-4',
          inputTokens: 100,
          outputTokens: 200,
          latencyMs: 1500,
          usedFallback: false,
          metadata: expect.objectContaining({
            parallelExecution: true,
            parallelGroupId: 'group-1',
            status: 'completed',
            routeRoadmap: expect.objectContaining({
              finalProvider: 'ANTHROPIC',
              finalModel: 'claude-sonnet-4',
            }),
            progressSummary: expect.arrayContaining([
              expect.objectContaining({ label: 'Request accepted', status: 'completed' }),
              expect.objectContaining({ label: 'Response complete', status: 'completed' }),
            ]),
          }),
        }),
      );

      expect(mockChatMessagesRepository.create).toHaveBeenCalledWith(
        expect.objectContaining({
          threadId: 'thread-1',
          role: 'ASSISTANT',
          content: 'Gemini response',
          provider: 'GEMINI',
          model: 'gemini-2.5-flash',
          metadata: expect.objectContaining({
            parallelExecution: true,
            parallelGroupId: 'group-1',
            status: 'completed',
            routeRoadmap: expect.objectContaining({
              finalProvider: 'GEMINI',
              finalModel: 'gemini-2.5-flash',
            }),
          }),
        }),
      );
    });

    it('should store failed responses with error content', async () => {
      const responses: ParallelModelResponse[] = [
        {
          provider: 'ANTHROPIC',
          model: 'claude-sonnet-4',
          content: '',
          latencyMs: 0,
          inputTokens: null,
          outputTokens: null,
          status: 'failed',
          errorMessage: 'Provider timeout',
        },
      ];

      await (manager as any).storeAssistantMessages('user-1', 'thread-1', 'group-1', responses);

      expect(mockChatMessagesRepository.create).toHaveBeenCalledWith(
        expect.objectContaining({
          content: 'Error: Provider timeout',
          metadata: expect.objectContaining({
            parallelExecution: true,
            parallelGroupId: 'group-1',
            status: 'failed',
            progressSummary: expect.arrayContaining([
              expect.objectContaining({ label: 'Response failed', status: 'error' }),
            ]),
          }),
        }),
      );
    });

    it('should store all responses even if some failed', async () => {
      const responses: ParallelModelResponse[] = [
        {
          provider: 'ANTHROPIC',
          model: 'claude-sonnet-4',
          content: 'Success',
          latencyMs: 1200,
          inputTokens: 50,
          outputTokens: 100,
          status: 'completed',
          errorMessage: null,
        },
        {
          provider: 'GEMINI',
          model: 'gemini-2.5-flash',
          content: '',
          latencyMs: 0,
          inputTokens: null,
          outputTokens: null,
          status: 'failed',
          errorMessage: 'Rate limited',
        },
      ];

      await (manager as any).storeAssistantMessages('user-1', 'thread-1', 'group-1', responses);

      expect(mockChatMessagesRepository.create).toHaveBeenCalledTimes(2);
    });

    it('should handle failed response with null errorMessage', async () => {
      const responses: ParallelModelResponse[] = [
        {
          provider: 'ANTHROPIC',
          model: 'claude-sonnet-4',
          content: '',
          latencyMs: 0,
          inputTokens: null,
          outputTokens: null,
          status: 'failed',
          errorMessage: null,
        },
      ];

      await (manager as any).storeAssistantMessages('user-1', 'thread-1', 'group-1', responses);

      expect(mockChatMessagesRepository.create).toHaveBeenCalledWith(
        expect.objectContaining({
          content: 'Error: Unknown error',
        }),
      );
    });
  });

  describe('buildFailedResponse', () => {
    it('should return correct shape with status failed', () => {
      const result: ParallelModelResponse = (manager as any).buildFailedResponse(
        'ANTHROPIC',
        'claude-sonnet-4',
        'Connection refused',
      );

      expect(result.provider).toBe('ANTHROPIC');
      expect(result.model).toBe('claude-sonnet-4');
      expect(result.status).toBe('failed');
      expect(result.errorMessage).toBe('Connection refused');
      expect(result.content).toBe('');
      expect(result.inputTokens).toBeNull();
      expect(result.outputTokens).toBeNull();
    });

    it('should use provided latencyMs when given', () => {
      const result: ParallelModelResponse = (manager as any).buildFailedResponse(
        'GEMINI',
        'gemini-2.5-flash',
        'Timeout',
        5000,
      );

      expect(result.latencyMs).toBe(5000);
    });

    it('should default latencyMs to 0 when not provided', () => {
      const result: ParallelModelResponse = (manager as any).buildFailedResponse(
        'GEMINI',
        'gemini-2.5-flash',
        'Error',
      );

      expect(result.latencyMs).toBe(0);
    });
  });

  describe('executeInBackground', () => {
    it('should assemble context, execute models, store results, and emit completion', async () => {
      mockChatExecutionManager.callProvider.mockResolvedValue({
        content: 'Response',
        provider: 'ANTHROPIC',
        model: 'claude-sonnet-4',
        latencyMs: 1000,
        inputTokens: 50,
        outputTokens: 100,
      });

      await (manager as any).executeInBackground(
        'user-1',
        'thread-1',
        'group-1',
        'user prompt',
        [{ provider: 'ANTHROPIC', model: 'claude-sonnet-4' }],
        disabledJudgeConfig,
        disabledCriticConfig,
      );

      expect(mockContextAssemblyManager.assemble).toHaveBeenCalled();
      expect(mockChatExecutionManager.callProvider).toHaveBeenCalledTimes(1);
      // 1 from executeParallel user message setup is not counted here since beforeEach resets
      // storeAssistantMessages creates messages for the responses
      expect(mockChatMessagesRepository.create).toHaveBeenCalled();
      expect(mockChatStreamService.emitCompletion).toHaveBeenCalledWith(
        'thread-1',
        'parallel',
        'parallel',
      );
    });

    it('should store error message and emit error when background execution fails', async () => {
      mockChatThreadsRepository.findById.mockRejectedValue(new Error('DB connection lost'));

      await (manager as any).executeInBackground(
        'user-1',
        'thread-1',
        'group-1',
        'user prompt',
        sampleModels,
        disabledJudgeConfig,
        disabledCriticConfig,
      );

      // Should store a failed response
      expect(mockChatMessagesRepository.create).toHaveBeenCalledWith(
        expect.objectContaining({
          content: expect.stringContaining('Parallel execution failed'),
          metadata: expect.objectContaining({
            parallelExecution: true,
            status: 'failed',
          }),
        }),
      );

      expect(mockChatStreamService.emitError).toHaveBeenCalledWith(
        'thread-1',
        expect.stringContaining('Parallel execution failed'),
      );
    });
  });

  // `extractThreadSettings` moved into ChatContextGatewayManager, which three
  // managers now share instead of each carrying a copy. Its behaviour is
  // asserted there, in chat-context-gateway.manager.spec.ts — including the
  // fields this copy never checked, such as useCrossThreadContext.
});
