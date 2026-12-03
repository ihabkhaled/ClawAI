import { type Mock, vi } from 'vitest';
import { PaygSurface, TokenLedgerContext } from '@claw/shared-types';

import { InternalGenerateSettlement } from '../enums/internal-generate-settlement.enum';
import { ChatExecutionManager } from '../managers/chat-execution.manager';
import { ProviderStreamExecutor } from '../managers/provider-stream-executor.manager';
import type { ContextAssemblyManager } from '../managers/context-assembly.manager';
import type { GeminiFilesApiManager } from '../managers/gemini-files-api.manager';
import type { JudgeRefereeManager } from '../managers/judge-referee.manager';
import type { QualityCheckManager } from '../managers/quality-check.manager';
import type { SearchFirstManager } from '../managers/search-first.manager';
import type { AccessControlService } from '../services/access-control.service';
import type { ChatStreamService } from '../services/chat-stream.service';
import type { StreamCancellationService } from '../services/stream-cancellation.service';
import type { AssembledContext } from '../types/context.types';
import type { InternalGenerateArgs } from '../types/internal-generate.types';
import { createFakePaygAccessControl } from './helpers/fake-payg-access-control.helper';

// ADR-267: Gemini's OpenAI-compatible surface counts hidden thinking only in `total_tokens`.
// It is recorded as the platform's cost and changes nothing a user is charged or counted for.

vi.mock('../clients/model-exposure.client', () => ({
  ModelExposureClient: vi.fn(function () {
    return { isExposed: vi.fn().mockResolvedValue(true) };
  }),
}));
vi.mock('../clients/provider-credit-headroom.client', () => ({
  ProviderCreditHeadroomClient: vi.fn(function () {
    return { affordableOutputTokens: vi.fn().mockResolvedValue(undefined) };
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

// Measured on gemini-3-flash-preview, 2026-12-01: 6952 total, 3000 prompt, 20 visible.
const HIDDEN = 3932;
const usageWith = (total: number): Record<string, number> => ({
  prompt_tokens: 3000,
  completion_tokens: 20,
  total_tokens: total,
});

type Access = ReturnType<typeof createFakePaygAccessControl>;

const makeAccess = (): Access => createFakePaygAccessControl();

const silentStream = (): ChatStreamService =>
  new Proxy({}, { get: () => vi.fn() }) as unknown as ChatStreamService;

function build(access: Access): ChatExecutionManager {
  const stream = silentStream();
  return new ChatExecutionManager(
    {
      buildPromptString: vi.fn().mockReturnValue('a prompt'),
      buildChatMessages: vi.fn().mockReturnValue([{ role: 'user', content: 'hi' }]),
      buildGeminiChatMessages: vi.fn().mockReturnValue([{ role: 'user', content: 'hi' }]),
    } as unknown as ContextAssemblyManager,
    {} as unknown as QualityCheckManager,
    { setExecutionManager: vi.fn() } as unknown as JudgeRefereeManager,
    stream,
    {} as unknown as SearchFirstManager,
    access as unknown as AccessControlService,
    {} as unknown as GeminiFilesApiManager,
    undefined,
    new ProviderStreamExecutor(stream),
    {
      register: () => new AbortController(),
      getController: vi.fn(),
      release: vi.fn(),
      carryStop: vi.fn(),
    } as unknown as StreamCancellationService,
  );
}

const context = (): AssembledContext =>
  ({
    userId: 'user-1',
    systemPrompt: null,
    threadMessages: [{ id: 'um-1', threadId: 'th-1', role: 'USER', content: 'hi' }],
    memories: [],
    contextPackItems: [],
    fileContents: [],
    workspaceCitations: [],
    researchEvidence: [],
    researchRequested: false,
    tokenBudget: 4096,
  }) as unknown as AssembledContext;

const connector = {
  ok: true,
  status: 200,
  data: { baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai', apiKey: 'k' },
};

function buffered(total: number): void {
  httpRequest.mockImplementation(async (options: { url: string }) =>
    options.url.includes('/internal/connectors/config')
      ? connector
      : {
          ok: true,
          status: 200,
          data: {
            choices: [{ message: { content: 'answer' }, finish_reason: 'stop' }],
            usage: usageWith(total),
          },
        },
  );
}

const sse = (payload: unknown): string => `data: ${JSON.stringify(payload)}\n\n`;

function streamed(chunks: string[], after?: () => never): void {
  httpRequest.mockResolvedValue(connector);
  httpStream.mockImplementation(async () => ({
    ok: true,
    status: 200,
    errorBody: '',
    chunks: (async function* generate() {
      for (const chunk of chunks) {
        yield chunk;
      }
      after?.();
    })(),
  }));
}

const answerStream = (total: number): string[] => [
  sse({ choices: [{ delta: { content: 'answer' }, finish_reason: 'stop' }] }),
  sse({ choices: [], usage: usageWith(total) }),
  'data: [DONE]\n\n',
];

const lane = (signal?: AbortSignal) => ({
  threadId: 'th-1',
  messageId: 'am-1',
  laneId: 'lane-1',
  ...(signal === undefined ? {} : { abortSignal: signal }),
});

const callBuffered = (
  manager: ChatExecutionManager,
  provider: string,
  ledger?: TokenLedgerContext,
) =>
  manager.callProvider(
    provider,
    'gemini-3-flash-preview',
    context(),
    Date.now(),
    false,
    undefined,
    undefined,
    undefined,
    ledger,
  );

const callStreamed = (manager: ChatExecutionManager, signal?: AbortSignal) =>
  manager.streamModelForLane(
    'GEMINI',
    'gemini-3-flash-preview',
    context(),
    Date.now(),
    undefined,
    lane(signal),
  );

/** Everything that moves a user's money, credit, tokens or quota. */
const billing = (access: Access): unknown => ({
  reserve: access.reserveCredit.mock.calls.map((call) => ({
    ...(call[0] as Record<string, unknown>),
    requestId: 'any',
  })),
  finalize: access.finalizeCredit.mock.calls.map((call) => call.slice(1)),
  release: access.releaseCredit.mock.calls.map((call) => call.slice(1)),
  quota: access.recordUsage.mock.calls,
});

beforeEach(() => {
  vi.clearAllMocks();
  appConfigGet.mockReturnValue({
    CONNECTOR_SERVICE_URL: 'http://connector:4011',
    OLLAMA_GENERATE_TIMEOUT_MS: 10_000,
    AUTH_SERVICE_URL: 'http://auth:4001',
    ENABLE_GEMINI_FILES_API: false,
    ENABLE_ANTHROPIC_NATIVE_PDF: false,
  });
});

describe('Gemini hidden thinking is recorded and never billed (ADR-267)', () => {
  it.each([
    TokenLedgerContext.CHAT,
    TokenLedgerContext.REGENERATE,
    TokenLedgerContext.COMPARE,
    TokenLedgerContext.JUDGE,
    TokenLedgerContext.PIPELINE,
  ])('records it for a buffered %s call', async (ledger) => {
    const access = makeAccess();
    buffered(3020 + HIDDEN);

    await callBuffered(build(access), 'GEMINI', ledger);

    expect(access.recordUnbilledThinking).toHaveBeenCalledTimes(1);
    expect(access.recordUnbilledThinking).toHaveBeenCalledWith({
      userId: 'user-1',
      provider: 'GEMINI',
      model: 'gemini-3-flash-preview',
      thinkingTokens: HIDDEN,
      promptTokens: 3000,
      context: ledger,
      answered: true,
    });
  });

  it('charges and counts exactly what it did without the thinking', async () => {
    const without = makeAccess();
    buffered(3020);
    await callBuffered(build(without), 'GEMINI');

    const withThinking = makeAccess();
    buffered(3020 + HIDDEN);
    await callBuffered(build(withThinking), 'GEMINI');

    expect(without.recordUnbilledThinking).not.toHaveBeenCalled();
    expect(withThinking.recordUnbilledThinking).toHaveBeenCalledTimes(1);
    expect(billing(withThinking)).toEqual(billing(without));
    expect(withThinking.finalizeCredit.mock.calls[0]?.[1]).toEqual({
      promptTokens: 3000,
      completionTokens: 20,
      cachedPromptTokens: 0,
      reasoningTokens: 0,
    });
  });

  it('records nothing for another provider with the same totals', async () => {
    const access = makeAccess();
    buffered(3020 + HIDDEN);

    await callBuffered(build(access), 'OPENROUTER');

    expect(access.recordUnbilledThinking).not.toHaveBeenCalled();
  });

  it('records it for a streamed answer, and bills the stream as before', async () => {
    const without = makeAccess();
    streamed(answerStream(3020));
    await callStreamed(build(without));

    const withThinking = makeAccess();
    streamed(answerStream(3020 + HIDDEN));
    await callStreamed(build(withThinking));

    expect(without.recordUnbilledThinking).not.toHaveBeenCalled();
    expect(withThinking.recordUnbilledThinking).toHaveBeenCalledWith(
      expect.objectContaining({
        thinkingTokens: HIDDEN,
        context: TokenLedgerContext.COMPARE,
        answered: true,
      }),
    );
    expect(billing(withThinking)).toEqual(billing(without));
  });

  it('records what a stopped stream had already reported', async () => {
    const access = makeAccess();
    const stop = new AbortController();
    streamed(answerStream(3020 + HIDDEN).slice(0, 2), () => {
      stop.abort();
      throw new Error('aborted');
    });

    const response = await callStreamed(build(access), stop.signal);

    expect(response.finishReason).toBe('cancelled');
    expect(access.recordUnbilledThinking).toHaveBeenCalledWith(
      expect.objectContaining({ thinkingTokens: HIDDEN }),
    );
  });

  it('records nothing for a stream stopped before any usage: it is never guessed', async () => {
    const access = makeAccess();
    const stop = new AbortController();
    streamed([sse({ choices: [{ delta: { content: 'part' } }] })], () => {
      stop.abort();
      throw new Error('aborted');
    });

    await callStreamed(build(access), stop.signal);

    expect(access.recordUnbilledThinking).not.toHaveBeenCalled();
  });

  it('records a stream that failed after thinking only, while charging and counting nothing', async () => {
    const access = makeAccess();
    streamed([
      sse({
        choices: [{ delta: {}, finish_reason: 'length' }],
        usage: { prompt_tokens: 3000, completion_tokens: 0, total_tokens: 3000 + HIDDEN },
      }),
      'data: [DONE]\n\n',
    ]);

    await expect(callStreamed(build(access))).rejects.toMatchObject({
      code: 'STREAM_EMPTY_RESPONSE',
    });

    expect(access.recordUnbilledThinking).toHaveBeenCalledWith(
      expect.objectContaining({ thinkingTokens: HIDDEN, promptTokens: 3000, answered: false }),
    );
    expect(access.releaseCredit).toHaveBeenCalledTimes(1);
    expect(access.finalizeCredit).not.toHaveBeenCalled();
    expect(access.recordUsage).not.toHaveBeenCalled();
  });
});

describe('native generateContent (ADR-267 changes nothing here)', () => {
  it('keeps thinking inside the billed completion and records nothing on top', async () => {
    appConfigGet.mockReturnValue({
      CONNECTOR_SERVICE_URL: 'http://connector:4011',
      ENABLE_GEMINI_FILES_API: true,
      ENABLE_ANTHROPIC_NATIVE_PDF: false,
    });
    httpRequest.mockImplementation(async (options: { url: string }) =>
      options.url.includes('/internal/connectors/config')
        ? connector
        : {
            ok: true,
            status: 200,
            data: {
              candidates: [{ content: { parts: [{ text: 'answer' }] }, finishReason: 'STOP' }],
              usageMetadata: {
                promptTokenCount: 3000,
                candidatesTokenCount: 20,
                thoughtsTokenCount: HIDDEN,
                totalTokenCount: 3020 + HIDDEN,
              },
            },
          },
    );
    const access = makeAccess();

    await callBuffered(build(access), 'GEMINI');

    expect(access.finalizeCredit.mock.calls[0]?.[1]).toEqual({
      promptTokens: 3000,
      completionTokens: 20 + HIDDEN,
      cachedPromptTokens: 0,
      reasoningTokens: HIDDEN,
    });
    expect(access.recordUnbilledThinking).not.toHaveBeenCalled();
  });
});

describe('internal generate (ADR-267)', () => {
  const args = (overrides: Partial<InternalGenerateArgs> = {}): InternalGenerateArgs => ({
    userId: 'user-1',
    requestId: 'req-1',
    surface: PaygSurface.WORKSPACE_ACTION,
    provider: 'GEMINI',
    model: 'gemini-3-flash-preview',
    systemPrompt: 'system',
    userPrompt: 'user',
    ...overrides,
  });

  const manager = (access: Access): ChatExecutionManager => {
    Object.assign(access, {
      assertCanSendMessage: vi.fn().mockResolvedValue(undefined),
      assertCanUsePlatformHighlightPick: vi.fn().mockResolvedValue(undefined),
    });
    return build(access);
  };

  it('records the thinking of a user call', async () => {
    const access = makeAccess();
    buffered(3020 + HIDDEN);

    await manager(access).generateOnce(args());

    expect(access.recordUnbilledThinking).toHaveBeenCalledWith(
      expect.objectContaining({ thinkingTokens: HIDDEN, context: PaygSurface.WORKSPACE_ACTION }),
    );
  });

  it('records the thinking of a streamed user call', async () => {
    const access = makeAccess();
    streamed(answerStream(3020 + HIDDEN));

    await manager(access).generateOnceStream(args(), {
      signal: new AbortController().signal,
      onActivity: vi.fn(),
    });

    expect(access.recordUnbilledThinking).toHaveBeenCalledTimes(1);
    expect(access.recordUnbilledThinking).toHaveBeenCalledWith(
      expect.objectContaining({ thinkingTokens: HIDDEN }),
    );
  });

  it('records a caller-settled pick without charging or counting it', async () => {
    const access = makeAccess();
    Object.assign(access, { assertCanUseHighlightPick: vi.fn().mockResolvedValue(undefined) });
    buffered(3020 + HIDDEN);

    await manager(access).generateOnce(
      args({
        surface: PaygSurface.HIGHLIGHT_MODELS,
        settlement: InternalGenerateSettlement.CALLER,
      }),
    );

    expect(access.recordUnbilledThinking).toHaveBeenCalledTimes(1);
    expect(access.finalizeCredit).not.toHaveBeenCalled();
    expect(access.recordUsage).not.toHaveBeenCalled();
  });

  it('leaves a platform-paid call to the caller that books its own cost', async () => {
    const access = makeAccess();
    buffered(3020 + HIDDEN);

    await manager(access).generateOnce(
      args({ surface: PaygSurface.HIGHLIGHT_MODELS, platformPaid: true }),
    );

    expect(access.recordUnbilledThinking).not.toHaveBeenCalled();
  });
});
