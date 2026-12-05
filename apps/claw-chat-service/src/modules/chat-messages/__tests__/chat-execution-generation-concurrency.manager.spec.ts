import { type Mock, vi } from 'vitest';

import { ChatExecutionManager } from '../managers/chat-execution.manager';
import type { ContextAssemblyManager } from '../managers/context-assembly.manager';
import type { QualityCheckManager } from '../managers/quality-check.manager';
import type { JudgeRefereeManager } from '../managers/judge-referee.manager';
import type { ChatStreamService } from '../services/chat-stream.service';
import type { LocalModelSelectionService } from '../services/local-model-selection.service';
import type { AccessControlService } from '../services/access-control.service';
import type { AssembledContext } from '../types/context.types';
import type { GenerationConcurrencyService } from '../services/generation-concurrency.service';
import { createFakePaygAccessControl } from './helpers/fake-payg-access-control.helper';

// Mirrors the mocking pattern of `chat-execution.manager.spec.ts`: these are
// genuine unit tests of the concurrency gate added for
// docs/11-runbooks/pentest-findings-2026-12-05-local-dos-resilience.md §3, not
// an integration test of the whole candidate chain.
vi.mock('../clients/model-exposure.client', () => ({
  ModelExposureClient: vi.fn(function () {
    return { isExposed: vi.fn().mockResolvedValue(true) };
  }),
}));
vi.mock('../../../common/utilities', () => ({
  httpRequest: vi.fn(),
  buildInterServiceAuthHeader: vi.fn(() => 'Service test-token'),
  recordGet: <T>(record: Record<string, T> | undefined | null, key: string): T | undefined => {
    return !record
      ? undefined
      : (Object.entries(record).find(([k]) => k === key)?.[1] as T | undefined);
  },
}));

const { httpRequest } = (await vi.importMock('../../../common/utilities')) as { httpRequest: Mock };
const { appConfigGet } = vi.hoisted(() => ({ appConfigGet: vi.fn() }));
vi.mock('../../../app/config/app.config', () => ({ AppConfig: { get: appConfigGet } }));

const DEFAULT_APP_CONFIG = {
  OLLAMA_SERVICE_URL: 'http://ollama:4008',
  OLLAMA_GENERATE_TIMEOUT_MS: 10_000,
  CONNECTOR_SERVICE_URL: 'http://connector:4011',
  FILE_GENERATION_SERVICE_URL: 'http://file-generation:4013',
  LLAMACPP_SERVICE_URL: 'http://llamacpp-service:4017',
};

const makeContext = (userId: string): AssembledContext =>
  ({
    userId,
    systemPrompt: null,
    threadMessages: [{ id: 'msg-1', threadId: 'thread-1', role: 'USER', content: 'hi' }],
    memories: [],
    contextPackItems: [],
    fileContents: [],
    workspaceCitations: [],
    researchEvidence: [],
    researchRequested: false,
    tokenBudget: 4096,
  }) as unknown as AssembledContext;

const SUCCESSFUL_LLAMACPP_RESPONSE = {
  ok: true,
  status: 200,
  data: {
    id: 'chatcmpl-1',
    choices: [
      { index: 0, message: { role: 'assistant', content: 'answer' }, finish_reason: 'stop' },
    ],
    usage: { prompt_tokens: 4, completion_tokens: 2 },
  },
};

function buildManager(
  generationConcurrency: Partial<Record<keyof GenerationConcurrencyService, Mock>> | undefined,
): ChatExecutionManager {
  const contextAssembly = {
    buildPromptString: vi.fn().mockReturnValue('prompt'),
    buildChatMessages: vi.fn().mockReturnValue([{ role: 'user', content: 'hi' }]),
    buildGeminiChatMessages: vi.fn().mockReturnValue([{ role: 'user', content: 'hi' }]),
  };
  const qualityManager = {
    checkResponseQuality: vi.fn().mockReturnValue({ score: 0.9, reasons: [] }),
    shouldReRoute: vi.fn().mockReturnValue({ shouldReRoute: false }),
  };
  const judgeManager = {
    setExecutionManager: vi.fn(),
    shouldActivate: vi.fn().mockReturnValue(false),
    evaluate: vi.fn(),
    buildMetadata: vi.fn().mockReturnValue({ judgeEnabled: true }),
  };
  const streamService = {
    emitRouterStarted: vi.fn(),
    emitProviderSelected: vi.fn(),
    emitResponseStreaming: vi.fn(),
    startResponseProgressHeartbeat: vi.fn().mockReturnValue(vi.fn()),
    emitFallbackAttempt: vi.fn(),
    emitError: vi.fn(),
  };
  const localModelSelection = {
    resolveDefaultModel: vi.fn().mockResolvedValue('qwen3:1.7b'),
    resolveModelList: vi.fn().mockResolvedValue(['qwen3:7b']),
  };
  const accessControl = createFakePaygAccessControl();

  return new ChatExecutionManager(
    contextAssembly as unknown as ContextAssemblyManager,
    qualityManager as unknown as QualityCheckManager,
    judgeManager as unknown as JudgeRefereeManager,
    streamService as unknown as ChatStreamService,
    {
      run: vi.fn().mockImplementation(async (_q: string, ctx: unknown) => ({
        context: ctx,
        outcome: { applied: false, results: [], runId: null, warning: null },
      })),
    } as any,
    accessControl as unknown as AccessControlService,
    { uploadFile: vi.fn(), getCachedOrUpload: vi.fn() } as any,
    localModelSelection as unknown as LocalModelSelectionService,
    undefined, // providerStreamExecutor
    undefined, // streamCancellation
    undefined, // attachmentDelivery
    undefined, // visionHelper
    undefined, // videoDelivery
    undefined, // modelOutputLimits
    undefined, // sharedProviderBreaker
    undefined, // videoGeneration
    undefined, // modelUnavailable
    undefined, // promptCachePolicy
    undefined, // pluginToolLoop
    undefined, // mediaToolLoop
    undefined, // contextGateway
    generationConcurrency as unknown as GenerationConcurrencyService | undefined,
  );
}

describe('ChatExecutionManager generation concurrency gate (pentest findings 2026-12-05 §3)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    httpRequest.mockReset();
    appConfigGet.mockReturnValue(DEFAULT_APP_CONFIG);
  });

  it('calls the provider once slotted, and releases the slot afterwards', async () => {
    httpRequest.mockResolvedValue(SUCCESSFUL_LLAMACPP_RESPONSE);
    const acquire = vi.fn().mockResolvedValue({ acquired: true, slotId: 'slot-1' });
    const release = vi.fn().mockResolvedValue(undefined);
    const manager = buildManager({ acquire, release });

    const result = await manager.callProvider(
      'local-llamacpp',
      'glm-5.1:Q4_K_M',
      makeContext('user-1'),
      Date.now(),
      false,
    );

    expect(result.content).toBe('answer');
    expect(acquire).toHaveBeenCalledWith('user-1');
    expect(release).toHaveBeenCalledWith('user-1', 'slot-1');
  });

  it('refuses a new call once the user is already at the cap, and never dials the provider', async () => {
    const acquire = vi.fn().mockResolvedValue({ acquired: false, slotId: 'slot-2' });
    const release = vi.fn().mockResolvedValue(undefined);
    const manager = buildManager({ acquire, release });

    await expect(
      manager.callProvider(
        'local-llamacpp',
        'glm-5.1:Q4_K_M',
        makeContext('user-1'),
        Date.now(),
        false,
      ),
    ).rejects.toMatchObject({ code: 'GENERATION_CONCURRENCY_LIMIT_EXCEEDED' });
    expect(httpRequest).not.toHaveBeenCalled();
    expect(release).not.toHaveBeenCalled();
  });

  it('releases the slot even when the provider call fails', async () => {
    httpRequest.mockRejectedValue(new Error('provider down'));
    const acquire = vi.fn().mockResolvedValue({ acquired: true, slotId: 'slot-3' });
    const release = vi.fn().mockResolvedValue(undefined);
    const manager = buildManager({ acquire, release });

    await expect(
      manager.callProvider(
        'local-llamacpp',
        'glm-5.1:Q4_K_M',
        makeContext('user-1'),
        Date.now(),
        false,
      ),
    ).rejects.toThrow();
    expect(release).toHaveBeenCalledWith('user-1', 'slot-3');
  });

  it('is a no-op (always allows the call) with no GenerationConcurrencyService injected', async () => {
    httpRequest.mockResolvedValue(SUCCESSFUL_LLAMACPP_RESPONSE);
    const manager = buildManager(undefined);

    const result = await manager.callProvider(
      'local-llamacpp',
      'glm-5.1:Q4_K_M',
      makeContext('user-1'),
      Date.now(),
      false,
    );

    expect(result.content).toBe('answer');
  });
});
