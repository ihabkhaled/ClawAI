import { type Mock, vi } from 'vitest';

import { ChatSurface } from '../../../common/enums/chat-surface.enum';
import { ChatExecutionManager } from '../managers/chat-execution.manager';
import { MediaToolLoopManager } from '../managers/media-tool-loop.manager';
import { ProviderCircuitBreakerManager } from '../managers/provider-circuit-breaker.manager';
import { ProviderStreamExecutor } from '../managers/provider-stream-executor.manager';
import { SamplingParameterSupportManager } from '../managers/sampling-parameter-support.manager';
import type { ContextAssemblyManager } from '../managers/context-assembly.manager';
import type { GeminiFilesApiManager } from '../managers/gemini-files-api.manager';
import type { JudgeRefereeManager } from '../managers/judge-referee.manager';
import type { QualityCheckManager } from '../managers/quality-check.manager';
import type { SearchFirstManager } from '../managers/search-first.manager';
import type { ModelOutputLimitClient } from '../clients/model-output-limit.client';
import type { AccessControlService } from '../services/access-control.service';
import type { ChatStreamService } from '../services/chat-stream.service';
import type { StreamCancellationService } from '../services/stream-cancellation.service';
import type { AssembledContext } from '../types/context.types';
import { createFakePaygAccessControl } from './helpers/fake-payg-access-control.helper';

// 2026-11-29 billing gap: a Compare lane's hold is taken before any lane runs.
// A lane that stops before the provider is dialled (the circuit breaker, the
// provider key's credit pre-flight, a plan notice) left that hold parked until
// auth's sweeper reclaimed it. And a media lane's second try reused the hold the
// first try had already released, so the answer it got was never charged.

const headroom = vi.hoisted(() => ({ affordableOutputTokens: vi.fn() }));
vi.mock('../clients/model-exposure.client', () => ({
  ModelExposureClient: vi.fn(function () {
    return { isExposed: vi.fn().mockResolvedValue(true) };
  }),
}));
vi.mock('../clients/provider-credit-headroom.client', () => ({
  ProviderCreditHeadroomClient: vi.fn(function () {
    return headroom;
  }),
}));
vi.mock('../../../common/utilities', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  httpRequest: vi.fn(),
  httpStream: vi.fn(),
}));
const { httpRequest, httpStream } = (await vi.importMock('../../../common/utilities')) as {
  httpRequest: Mock;
  httpStream: Mock;
};
const { appConfigGet } = vi.hoisted(() => ({ appConfigGet: vi.fn() }));
vi.mock('../../../app/config/app.config', () => ({ AppConfig: { get: appConfigGet } }));

const context = (text: string, overrides: Partial<AssembledContext> = {}): AssembledContext =>
  ({
    userId: 'user-1',
    systemPrompt: null,
    threadMessages: [{ id: 'um-1', threadId: 'th-1', role: 'USER', content: text }],
    memories: [],
    contextPackItems: [],
    fileContents: [],
    workspaceCitations: [],
    researchEvidence: [],
    researchRequested: false,
    tokenBudget: 4096,
    platformSurface: ChatSurface.COMPARE,
    ...overrides,
  }) as unknown as AssembledContext;

const LANE = {
  threadId: 'th-1',
  messageId: 'group-1:OPENROUTER:some/model',
  laneId: 'group-1:OPENROUTER:some/model',
  parallelGroupId: 'group-1',
};

async function* sse(content: string): AsyncGenerator<string> {
  yield `data: ${JSON.stringify({ choices: [{ delta: { content }, finish_reason: 'stop' }] })}\n\n`;
  yield `data: ${JSON.stringify({ choices: [], usage: { prompt_tokens: 9, completion_tokens: 3 } })}\n\n`;
}

function build(
  access: ReturnType<typeof createFakePaygAccessControl>,
  extra: { breaker?: ProviderCircuitBreakerManager; media?: MediaToolLoopManager } = {},
): ChatExecutionManager {
  const streamService = new Proxy(
    {},
    { get: (_t, p) => (p === 'startResponseProgressHeartbeat' ? () => () => {} : vi.fn()) },
  ) as unknown as ChatStreamService;
  return new ChatExecutionManager(
    {
      buildPromptString: vi.fn().mockReturnValue('a prompt'),
      buildChatMessages: vi.fn().mockReturnValue([{ role: 'user', content: 'hi' }]),
      buildGeminiChatMessages: vi.fn().mockReturnValue([{ role: 'user', content: 'hi' }]),
    } as unknown as ContextAssemblyManager,
    {} as unknown as QualityCheckManager,
    { setExecutionManager: vi.fn() } as unknown as JudgeRefereeManager,
    streamService,
    {} as unknown as SearchFirstManager,
    access as unknown as AccessControlService,
    {} as unknown as GeminiFilesApiManager,
    undefined,
    new ProviderStreamExecutor(streamService),
    {
      register: () => new AbortController(),
      release: vi.fn(),
      getController: vi.fn(),
    } as unknown as StreamCancellationService,
    undefined,
    undefined,
    undefined,
    {
      find: vi.fn().mockResolvedValue(undefined),
      record: vi.fn().mockResolvedValue(undefined),
    } as unknown as ModelOutputLimitClient,
    extra.breaker,
    undefined,
    undefined,
    undefined,
    undefined,
    extra.media,
  );
}

describe('a Compare lane hold is never left parked or spent twice', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    ProviderCircuitBreakerManager.resetAll();
    SamplingParameterSupportManager.forgetAll();
    headroom.affordableOutputTokens.mockResolvedValue(undefined);
    appConfigGet.mockReturnValue({
      CONNECTOR_SERVICE_URL: 'http://connector:4011',
      OLLAMA_GENERATE_TIMEOUT_MS: 10_000,
      ENABLE_GEMINI_FILES_API: false,
      ENABLE_ANTHROPIC_NATIVE_PDF: false,
    });
    httpRequest.mockImplementation(async () => ({
      ok: true,
      status: 200,
      data: { baseUrl: 'https://openrouter.ai/api/v1', apiKey: 'k' },
    }));
    httpStream.mockImplementation(async () => ({
      ok: true,
      status: 200,
      chunks: sse('a full enough answer to the question'),
    }));
  });

  const runLane = (
    manager: ChatExecutionManager,
    access: ReturnType<typeof createFakePaygAccessControl>,
    laneContext: AssembledContext = context('hello there'),
  ) =>
    manager.streamModelForLane(
      'OPENROUTER',
      'some/model',
      laneContext,
      Date.now(),
      undefined,
      LANE,
      { hold: access.hold },
    );

  it('releases the hold at once when the circuit breaker blocks the lane before its first try', async () => {
    const access = createFakePaygAccessControl();
    const breaker = {
      allowsCall: vi.fn().mockResolvedValue(false),
      recordOutcome: vi.fn(),
    } as unknown as ProviderCircuitBreakerManager;

    await expect(runLane(build(access, { breaker }), access)).rejects.toMatchObject({
      code: 'PROVIDER_CREDIT_EXHAUSTED',
    });

    expect(httpStream).not.toHaveBeenCalled();
    expect(access.releaseCredit).toHaveBeenCalledTimes(1);
    expect(access.releaseCredit).toHaveBeenCalledWith(access.hold, 'CANCELLED');
  });

  it('releases the hold when the provider key cannot pay for a minimal answer', async () => {
    headroom.affordableOutputTokens.mockResolvedValue(10);
    const access = createFakePaygAccessControl();

    await expect(runLane(build(access), access)).rejects.toMatchObject({
      code: 'PROVIDER_CREDIT_EXHAUSTED',
    });

    expect(httpStream).not.toHaveBeenCalled();
    expect(access.releaseCredit).toHaveBeenCalledTimes(1);
    expect(access.releaseCredit).toHaveBeenCalledWith(access.hold, 'CANCELLED');
  });

  it('releases the hold when the lane answers with the plan notice and calls no model', async () => {
    const access = createFakePaygAccessControl({ lockedPlanFeatures: ['allowImageGeneration'] });
    const media = new MediaToolLoopManager(access as unknown as AccessControlService);

    const result = await manager(access, media).streamModelForLane(
      'GROK',
      'grok-4',
      context('draw me a red fox'),
      Date.now(),
      undefined,
      LANE,
      { hold: access.hold },
    );

    expect(result.planFeatureRefusal).toBeDefined();
    expect(access.finalizeCredit).not.toHaveBeenCalled();
    expect(access.releaseCredit).toHaveBeenCalledTimes(1);
    expect(access.releaseCredit).toHaveBeenCalledWith(access.hold, 'CANCELLED');
  });

  const manager = (
    access: ReturnType<typeof createFakePaygAccessControl>,
    media: MediaToolLoopManager,
  ): ChatExecutionManager => build(access, { media });

  it('a media lane that retries without tools takes a new hold, not the released one', async () => {
    const access = createFakePaygAccessControl();
    const media = new MediaToolLoopManager(access as unknown as AccessControlService);
    let providerCalls = 0;
    httpRequest.mockImplementation(async (options: { url: string }) => {
      if (options.url.includes('/internal/connectors/config')) {
        return { ok: true, status: 200, data: { baseUrl: 'https://api.x.ai/v1', apiKey: 'k' } };
      }
      providerCalls += 1;
      return providerCalls === 1
        ? { ok: false, status: 400, data: { error: { message: 'tools are not supported' } } }
        : {
            ok: true,
            status: 200,
            data: {
              choices: [{ message: { content: 'plain answer' }, finish_reason: 'stop' }],
              usage: { prompt_tokens: 9, completion_tokens: 3 },
            },
          };
    });

    const result = await build(access, { media }).streamModelForLane(
      'GROK',
      'grok-4',
      context('draw me a red fox'),
      Date.now(),
      undefined,
      LANE,
      { hold: access.hold },
    );

    expect(result.content).toBe('plain answer');
    expect(access.releaseCredit).toHaveBeenCalledTimes(1);
    // The retry is a new paid call (rule 37 item 15): its own hold, then its settlement.
    expect(access.reserveCredit).toHaveBeenCalledTimes(1);
    expect(access.finalizeCredit).toHaveBeenCalledTimes(1);
  });

  it('a lane that answers settles its hold and releases nothing', async () => {
    const access = createFakePaygAccessControl();

    await runLane(build(access), access);

    expect(access.finalizeCredit).toHaveBeenCalledTimes(1);
    expect(access.releaseCredit).not.toHaveBeenCalled();
    expect(access.reserveCredit).not.toHaveBeenCalled();
  });

  it('a provider failure releases the hold exactly once', async () => {
    httpStream.mockResolvedValue({ ok: false, status: 500, errorBody: 'boom' });
    const access = createFakePaygAccessControl();

    await expect(runLane(build(access), access)).rejects.toBeDefined();

    expect(access.releaseCredit).toHaveBeenCalledTimes(1);
    expect(access.releaseCredit).toHaveBeenCalledWith(access.hold, 'PROVIDER_ERROR');
  });
});
