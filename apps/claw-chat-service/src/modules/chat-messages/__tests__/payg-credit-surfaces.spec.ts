import { type Mock, vi } from 'vitest';
import { HttpStatus } from '@nestjs/common';
import { BillingErrorCode, PaygSurface } from '@claw/shared-types';

import { ChatExecutionManager } from '../managers/chat-execution.manager';
import { ParallelExecutionManager } from '../managers/parallel-execution.manager';
import type { ContextAssemblyManager } from '../managers/context-assembly.manager';
import type { GeminiFilesApiManager } from '../managers/gemini-files-api.manager';
import type { JudgeRefereeManager } from '../managers/judge-referee.manager';
import type { CompareJudgeManager } from '../managers/compare-judge.manager';
import type { QualityCheckManager } from '../managers/quality-check.manager';
import type { ResearchEnricherManager } from '../managers/research-enricher.manager';
import type { SearchFirstManager } from '../managers/search-first.manager';
import type { AccessControlService } from '../services/access-control.service';
import type { ChatStreamService } from '../services/chat-stream.service';
import type { FileDeliveryRecordService } from '../services/file-delivery-record.service';
import type { LocalModelSelectionService } from '../services/local-model-selection.service';
import type { ChatMessagesRepository } from '../repositories/chat-messages.repository';
import type { ChatContextGatewayManager } from '../managers/chat-context-gateway.manager';
import type { AssembledContext } from '../types/context.types';
import { BusinessException } from '../../../common/errors';
import {
  PAYG_COMPARE_ALL_OR_NOTHING_CODE,
  PAYG_WORKFLOW_TOOL_LOOP,
} from '../constants/payg.constants';
import { createFakePaygAccessControl } from './helpers/fake-payg-access-control.helper';

vi.mock('../clients/model-exposure.client', () => ({
  ModelExposureClient: vi.fn(function () {
    return {
      isExposed: vi.fn().mockResolvedValue(true),
    };
  }),
}));
vi.mock('../../../common/utilities', () => ({
  httpRequest: vi.fn(),
  buildInterServiceAuthHeader: () => 'Service test-token',
  recordGet: <T>(record: Record<string, T> | undefined | null, key: string): T | undefined => {
    return !record
      ? undefined
      : (Object.entries(record).find(([k]) => k === key)?.[1] as T | undefined);
  },
  buildFileDeliveryEntries: vi.fn().mockReturnValue([]),
}));

const { httpRequest } = (await vi.importMock('../../../common/utilities')) as {
  httpRequest: Mock;
};
// AppConfig exposes a STATIC get(); neither a bare automock nor importMock
// hands that same static back, so the spec configured one object while the code
// under test read another. A hoisted vi.fn keeps both on one mock.
const { appConfigGet } = vi.hoisted(() => ({ appConfigGet: vi.fn() }));

vi.mock('../../../app/config/app.config', () => ({
  AppConfig: { get: appConfigGet },
}));

const AppConfig = { get: appConfigGet };

const DEFAULT_APP_CONFIG = {
  OLLAMA_SERVICE_URL: 'http://ollama:4008',
  OLLAMA_GENERATE_TIMEOUT_MS: 10_000,
  CONNECTOR_SERVICE_URL: 'http://connector:4011',
  OLLAMA_TOOL_LOOP_MAX_ITERATIONS: 50,
  OLLAMA_TOOL_LOOP_TOTAL_TIMEOUT_MS: 600_000,
  AUTH_SERVICE_URL: 'http://auth:4001',
  ENABLE_GEMINI_FILES_API: false,
};

const makeContext = (): AssembledContext =>
  ({
    userId: 'user-1',
    systemPrompt: null,
    threadMessages: [{ id: 'm1', threadId: 'thread-1', role: 'USER', content: 'question' }],
    memories: [],
    contextPackItems: [],
    fileContents: [],
    workspaceCitations: [],
    tokenBudget: 4096,
  }) as unknown as AssembledContext;

const toolTurn = (content: string, withToolCall: boolean): unknown => ({
  ok: true,
  status: 200,
  data: {
    model: 'deepseek-v4-pro',
    message: withToolCall
      ? {
          role: 'assistant',
          content,
          tool_calls: [{ function: { name: 'web_search', arguments: { query: 'react 19' } } }],
        }
      : { role: 'assistant', content },
    done: true,
    done_reason: 'stop',
    prompt_eval_count: 20,
    eval_count: 8,
  },
});

const buildExecution = (
  access: ReturnType<typeof createFakePaygAccessControl>,
): ChatExecutionManager =>
  new ChatExecutionManager(
    {
      buildPromptString: vi.fn().mockReturnValue('a prompt of some length'),
      buildChatMessages: vi.fn().mockReturnValue([{ role: 'user', content: 'hi' }]),
      buildGeminiChatMessages: vi.fn().mockReturnValue([{ role: 'user', content: 'hi' }]),
    } as unknown as ContextAssemblyManager,
    {
      checkResponseQuality: vi.fn().mockReturnValue({ score: 0.9, reasons: [] }),
      shouldReRoute: vi.fn().mockReturnValue({ shouldReRoute: false }),
    } as unknown as QualityCheckManager,
    {
      setExecutionManager: vi.fn(),
      shouldActivate: vi.fn().mockReturnValue(false),
    } as unknown as JudgeRefereeManager,
    {
      emitRouterStarted: vi.fn(),
      emitProviderSelected: vi.fn(),
      emitResponseStreaming: vi.fn(),
      startResponseProgressHeartbeat: vi.fn().mockReturnValue(vi.fn()),
      emitFallbackAttempt: vi.fn(),
      emitError: vi.fn(),
      emitProgressStage: vi.fn(),
    } as unknown as ChatStreamService,
    {
      run: vi.fn().mockImplementation(async (_q: string, ctx: unknown) => ({
        context: ctx,
        outcome: { applied: false, results: [], runId: null, warning: null },
      })),
    } as unknown as SearchFirstManager,
    access as unknown as AccessControlService,
    { uploadFile: vi.fn(), getCachedOrUpload: vi.fn() } as unknown as GeminiFilesApiManager,
    {
      resolveDefaultModel: vi.fn().mockResolvedValue('qwen3:1.7b'),
      resolveModelList: vi.fn().mockResolvedValue(['qwen3:7b']),
    } as unknown as LocalModelSelectionService,
  );

describe('PAYG credit — the Ollama Cloud tool loop bills every turn', () => {
  let accessControl: ReturnType<typeof createFakePaygAccessControl>;
  let manager: ChatExecutionManager;

  beforeEach(() => {
    vi.clearAllMocks();
    AppConfig.get.mockReturnValue(DEFAULT_APP_CONFIG);
    accessControl = createFakePaygAccessControl();
    manager = buildExecution(accessControl);
  });

  it('takes one hold per turn, not one for the whole run', async () => {
    // turn 1 wants a tool, the tool answers, turn 2 finishes. Two paid
    // completions, so two holds - billing this as one was the U11 finding.
    httpRequest
      .mockResolvedValueOnce(toolTurn('let me look that up', true))
      .mockResolvedValueOnce({ ok: true, status: 200, data: { results: [{ title: 't' }] } })
      .mockResolvedValueOnce(toolTurn('React 19 is the latest release.', false));

    const result = await manager.runOllamaCloudToolLoop({
      provider: 'OLLAMA',
      model: 'deepseek-v4-pro',
      initialBody: {
        model: 'deepseek-v4-pro',
        messages: [{ role: 'user', content: 'what is the latest react version?' }],
        stream: false,
      },
      baseUrl: 'https://ollama.com/api',
      apiKey: 'k',
      startTime: Date.now(),
      usedFallback: false,
      context: makeContext(),
    });

    expect(result.content).toBe('React 19 is the latest release.');
    // The words before the tool call are their own bubble, and add no paid call (ADR-289).
    expect(result.answerSegments).toEqual(['let me look that up']);
    expect(accessControl.reserveCredit).toHaveBeenCalledTimes(2);
    expect(accessControl.finalizeCredit).toHaveBeenCalledTimes(2);

    const ids = accessControl.reserveCredit.mock.calls.map((call) => call[0]['requestId']);
    // Distinct ids, or the second turn would reuse the first turn's hold and
    // the run would be billed once however long it ran.
    expect(new Set(ids).size).toBe(2);
    expect(ids[0]).toContain(':turn:1');
    expect(ids[1]).toContain(':turn:2');
    expect(accessControl.reserveCredit.mock.calls[0]?.[0]).toMatchObject({
      workflow: PAYG_WORKFLOW_TOOL_LOOP,
    });
  });

  it('does not repeat the last turn as a bubble when the capped loop answers with it', async () => {
    AppConfig.get.mockReturnValue({ ...DEFAULT_APP_CONFIG, OLLAMA_TOOL_LOOP_MAX_ITERATIONS: 1 });
    httpRequest
      .mockResolvedValueOnce(toolTurn('let me look that up', true))
      .mockResolvedValueOnce({ ok: true, status: 200, data: { results: [{ title: 't' }] } })
      .mockResolvedValueOnce({ ok: false, status: 500, data: {} });

    const result = await manager.runOllamaCloudToolLoop({
      provider: 'OLLAMA',
      model: 'deepseek-v4-pro',
      initialBody: {
        model: 'deepseek-v4-pro',
        messages: [{ role: 'user', content: 'what is the latest react version?' }],
        stream: false,
      },
      baseUrl: 'https://ollama.com/api',
      apiKey: 'k',
      startTime: Date.now(),
      usedFallback: false,
      context: makeContext(),
    });

    expect(result.content).toBe('let me look that up');
    expect(result.answerSegments).toBeUndefined();
  });

  describe('the one usage record of the loop (shared-meter M1.4)', () => {
    const twoTurns = (): void => {
      httpRequest
        .mockResolvedValueOnce(toolTurn('let me look that up', true))
        .mockResolvedValueOnce({ ok: true, status: 200, data: { results: [{ title: 't' }] } })
        .mockResolvedValueOnce(toolTurn('React 19 is the latest release.', false));
    };
    const runLoop = (holdLedger: { settled: string[]; unsettled: number }): Promise<unknown> =>
      manager.runOllamaCloudToolLoop({
        provider: 'OLLAMA',
        model: 'deepseek-v4-pro',
        initialBody: { model: 'deepseek-v4-pro', messages: [], stream: false },
        baseUrl: 'https://ollama.com/api',
        apiKey: 'k',
        startTime: Date.now(),
        usedFallback: false,
        context: makeContext(),
        holdLedger,
      });

    it('collects the hold of every turn that settled', async () => {
      twoTurns();
      accessControl.finalizeCredit.mockResolvedValue({ settled: true, billingMode: 'PAYG' });
      const ledger = { settled: [] as string[], unsettled: 0 };

      await runLoop(ledger);

      expect(ledger).toEqual({ settled: ['res-1', 'res-1'], unsettled: 0 });
    });

    it('marks a turn whose finalize failed, so the record keeps its row', async () => {
      twoTurns();
      accessControl.finalizeCredit
        .mockResolvedValueOnce({ settled: true, billingMode: 'PAYG' })
        .mockResolvedValueOnce(undefined);
      const ledger = { settled: [] as string[], unsettled: 0 };

      await runLoop(ledger);

      expect(ledger).toEqual({ settled: ['res-1'], unsettled: 1 });
    });
  });

  it('releases the turn hold when that turn fails', async () => {
    httpRequest.mockResolvedValueOnce({ ok: false, status: 502, data: { message: 'bad gateway' } });

    await expect(
      manager.runOllamaCloudToolLoop({
        provider: 'OLLAMA',
        model: 'deepseek-v4-pro',
        initialBody: { model: 'deepseek-v4-pro', messages: [], stream: false },
        baseUrl: 'https://ollama.com/api',
        apiKey: 'k',
        startTime: Date.now(),
        usedFallback: false,
        context: makeContext(),
      }),
    ).rejects.toBeDefined();

    expect(accessControl.releaseCredit).toHaveBeenCalledTimes(1);
    expect(accessControl.finalizeCredit).not.toHaveBeenCalled();
  });
});

describe('PAYG credit — compare is all-or-nothing (E2)', () => {
  let accessControl: ReturnType<typeof createFakePaygAccessControl>;
  let execution: ChatExecutionManager;
  let parallel: ParallelExecutionManager;

  const models = [
    { provider: 'OPENAI', model: 'gpt-5' },
    { provider: 'ANTHROPIC', model: 'claude-sonnet-4' },
    { provider: 'GEMINI', model: 'gemini-2.5-pro' },
  ];

  beforeEach(() => {
    vi.clearAllMocks();
    AppConfig.get.mockReturnValue(DEFAULT_APP_CONFIG);
    accessControl = createFakePaygAccessControl();
    execution = buildExecution(accessControl);
    parallel = new ParallelExecutionManager(
      execution,
      {
        withSearchLinks: vi.fn(async (request: { context: unknown }) => request.context),
        build: vi.fn().mockResolvedValue({
          context: makeContext(),
          thread: { id: 'thread-1' },
          threadSettings: undefined,
          messages: [],
          fileIds: [],
          latestUserMetadata: null,
        }),
      } as unknown as ChatContextGatewayManager,
      // These runs have the judge off, so the comparative judge is never asked.
      { judge: vi.fn() } as unknown as CompareJudgeManager,
      {
        create: vi.fn().mockResolvedValue({ id: 'msg-1', threadId: 'thread-1' }),
        findRecentByThreadId: vi.fn().mockResolvedValue([]),
      } as unknown as ChatMessagesRepository,
      {
        emitRequestAccepted: vi.fn(),
        emitProgressStage: vi.fn(),
        emitCompletion: vi.fn(),
        emitError: vi.fn(),
      } as unknown as ChatStreamService,
      { enrich: vi.fn() } as unknown as ResearchEnricherManager,
      { recordMany: vi.fn() } as unknown as FileDeliveryRecordService,
    );
  });

  it('reserves every lane before any provider is called', async () => {
    const holds = await Promise.all(
      models.map((target, index) =>
        execution.reserveCompareLane({
          provider: target.provider,
          model: target.model,
          context: makeContext(),
          requestId: `group:lane:${String(index)}`,
        }),
      ),
    );
    expect(holds).toHaveLength(3);
    expect(accessControl.reserveCredit).toHaveBeenCalledTimes(3);
    for (const call of accessControl.reserveCredit.mock.calls) {
      expect(call[0]).toMatchObject({ surface: PaygSurface.COMPARE });
    }
    // No provider was dialled while the lanes were being funded.
    expect(httpRequest).not.toHaveBeenCalled();
  });

  it('refuses the whole run and gives back every hold already taken', async () => {
    let calls = 0;
    accessControl.reserveCredit.mockImplementation(async () => {
      calls += 1;
      if (calls === 3) {
        throw new BusinessException(
          'no credit',
          BillingErrorCode.PAYG_CREDIT_EXHAUSTED,
          HttpStatus.PAYMENT_REQUIRED,
        );
      }
      return accessControl.hold;
    });

    // Reaches reserveAllLanes through the public background path; the manager
    // catches, stores a failed row and emits, so the assertion is on the meter.
    await parallel.executeParallel(
      'user-1',
      'thread-1',
      'compare these',
      models,
      { enabled: false, model: null },
      { enabled: false, model: null },
    );
    await new Promise((resolve) => setImmediate(resolve));

    expect(accessControl.reserveCredit).toHaveBeenCalledTimes(3);
    // The two lanes that WERE funded are handed straight back: a comparison
    // that cannot run in full must not leave the user paying for a fragment.
    expect(accessControl.releaseCredit).toHaveBeenCalledTimes(2);
    expect(httpRequest).not.toHaveBeenCalled();
  });

  it('names the shortfall instead of repeating the raw credit error', async () => {
    const refusal = new BusinessException(
      'no credit',
      BillingErrorCode.PAYG_CREDIT_EXHAUSTED,
      HttpStatus.PAYMENT_REQUIRED,
    );
    accessControl.reserveCredit.mockRejectedValue(refusal);

    const reserveAllLanes = (
      parallel as unknown as {
        reserveAllLanes: (m: typeof models, c: AssembledContext, g: string) => Promise<unknown>;
      }
    ).reserveAllLanes.bind(parallel);

    await expect(reserveAllLanes(models, makeContext(), 'group-1')).rejects.toMatchObject({
      code: PAYG_COMPARE_ALL_OR_NOTHING_CODE,
      status: HttpStatus.PAYMENT_REQUIRED,
    });
  });
});

describe('F092 — gateway headers reach internal-generate and the Ollama tool loop', () => {
  let accessControl: ReturnType<typeof createFakePaygAccessControl>;
  let manager: ChatExecutionManager;
  const gatewayHeaders = { 'x-portkey-config': 'cfg-1', authorization: 'Bearer gateway-override' };

  const postHeaders = (): Array<Record<string, string>> =>
    httpRequest.mock.calls
      .map((call) => call[0])
      .filter((req) => req.method === 'POST' && String(req.url).endsWith('/chat'))
      .map((req) => req.headers);

  beforeEach(() => {
    vi.clearAllMocks();
    AppConfig.get.mockReturnValue(DEFAULT_APP_CONFIG);
    accessControl = createFakePaygAccessControl();
    manager = buildExecution(accessControl);
  });

  it('sends them on every tool-loop turn without replacing the provider key', async () => {
    httpRequest
      .mockResolvedValueOnce(toolTurn('let me look that up', true))
      .mockResolvedValueOnce({ ok: true, status: 200, data: { results: [{ title: 't' }] } })
      .mockResolvedValueOnce(toolTurn('done', false));

    await manager.runOllamaCloudToolLoop({
      provider: 'OLLAMA',
      model: 'deepseek-v4-pro',
      initialBody: {
        model: 'deepseek-v4-pro',
        messages: [{ role: 'user', content: 'q' }],
        stream: false,
      },
      baseUrl: 'https://ollama.com/api',
      apiKey: 'provider-key',
      gatewayHeaders,
      startTime: Date.now(),
      usedFallback: false,
      context: makeContext(),
    });

    const sent = postHeaders();
    expect(sent).toHaveLength(2);
    for (const headers of sent) {
      expect(headers).toEqual({
        'x-portkey-config': 'cfg-1',
        Authorization: 'Bearer provider-key',
      });
    }
  });

  it('sends them on the cap-reached wrap-up POST too', async () => {
    AppConfig.get.mockReturnValue({ ...DEFAULT_APP_CONFIG, OLLAMA_TOOL_LOOP_MAX_ITERATIONS: 1 });
    httpRequest
      .mockResolvedValueOnce(toolTurn('let me look that up', true))
      .mockResolvedValueOnce({ ok: true, status: 200, data: { results: [{ title: 't' }] } })
      .mockResolvedValueOnce(toolTurn('wrapped answer', false));

    const result = await manager.runOllamaCloudToolLoop({
      provider: 'OLLAMA',
      model: 'deepseek-v4-pro',
      initialBody: {
        model: 'deepseek-v4-pro',
        messages: [{ role: 'user', content: 'q' }],
        stream: false,
      },
      baseUrl: 'https://ollama.com/api',
      apiKey: 'provider-key',
      gatewayHeaders,
      startTime: Date.now(),
      usedFallback: false,
      context: makeContext(),
    });

    expect(result.content).toBe('wrapped answer');
    const sent = postHeaders();
    expect(sent).toHaveLength(2);
    expect(sent[1]).toEqual({ 'x-portkey-config': 'cfg-1', Authorization: 'Bearer provider-key' });
  });

  it('keeps the plain provider header when the connector has no gateway headers', async () => {
    httpRequest.mockResolvedValueOnce(toolTurn('done', false));

    await manager.runOllamaCloudToolLoop({
      provider: 'OLLAMA',
      model: 'deepseek-v4-pro',
      initialBody: {
        model: 'deepseek-v4-pro',
        messages: [{ role: 'user', content: 'q' }],
        stream: false,
      },
      baseUrl: 'https://ollama.com/api',
      apiKey: 'provider-key',
      startTime: Date.now(),
      usedFallback: false,
      context: makeContext(),
    });

    expect(postHeaders()).toEqual([{ Authorization: 'Bearer provider-key' }]);
  });

  it('sends them on internal-generate (generateOnce) under the provider key', async () => {
    httpRequest
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        data: { baseUrl: 'https://gateway.example.com/v1', apiKey: 'provider-key', gatewayHeaders },
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        data: {
          model: 'gpt-5',
          choices: [{ message: { role: 'assistant', content: 'ok' }, finish_reason: 'stop' }],
          usage: { prompt_tokens: 5, completion_tokens: 1, total_tokens: 6 },
        },
      });

    const result = await manager.generateOnce({
      userId: 'user-1',
      requestId: 'thread-job-1:author-1:round-1',
      threadJobBudgetId: 'budget-1',
      surface: PaygSurface.THREADS,
      provider: 'OPENAI',
      model: 'gpt-5',
      systemPrompt: 'sys',
      userPrompt: 'hi',
    });

    expect(result.content).toBe('ok');
    expect(accessControl.reserveCredit).toHaveBeenCalledWith(
      expect.objectContaining({
        requestId: 'thread-job-1:author-1:round-1',
        threadJobBudgetId: 'budget-1',
        surface: PaygSurface.THREADS,
      }),
    );
    const providerCall = httpRequest.mock.calls[1]?.[0];
    expect(providerCall.url).toBe('https://gateway.example.com/v1/chat/completions');
    expect(providerCall.headers).toEqual({
      'x-portkey-config': 'cfg-1',
      Authorization: 'Bearer provider-key',
    });
  });
});
