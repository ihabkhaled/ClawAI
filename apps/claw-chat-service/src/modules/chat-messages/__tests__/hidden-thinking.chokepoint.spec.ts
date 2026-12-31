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

// ADR-357: Gemini's OpenAI-compatible surface counts hidden thinking only in `total_tokens`. The user
// pays for it once, as output; only the thinking of a call that answered nothing stays the platform's.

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
  model = 'gemini-3-flash-preview',
) =>
  manager.callProvider(
    provider,
    model,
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

/** What auth settles the hold on for the measured reply. */
const BILLED = {
  promptTokens: 3000,
  completionTokens: 20 + HIDDEN,
  cachedPromptTokens: 0,
  reasoningTokens: HIDDEN,
};

describe('Gemini hidden thinking is charged to the user once (ADR-357)', () => {
  it.each([
    TokenLedgerContext.CHAT,
    TokenLedgerContext.REGENERATE,
    TokenLedgerContext.COMPARE,
    TokenLedgerContext.JUDGE,
    TokenLedgerContext.PIPELINE,
  ])('charges and counts it on a buffered %s call', async (ledger) => {
    const access = makeAccess();
    buffered(3020 + HIDDEN);

    const response = await callBuffered(build(access), 'GEMINI', ledger);

    expect(access.finalizeCredit).toHaveBeenCalledTimes(1);
    expect(access.finalizeCredit.mock.calls[0]?.[1]).toEqual(BILLED);
    expect(access.recordUsage).toHaveBeenCalledTimes(1);
    expect(access.recordUsage).toHaveBeenCalledWith(
      expect.objectContaining({ inputTokens: 3000, outputTokens: 20 + HIDDEN }),
    );
    expect(response).not.toHaveProperty('unreportedOutputTokens');
    expect(access.recordUnbilledThinking).not.toHaveBeenCalled();
  });

  it('charges it on a streamed answer', async () => {
    const access = makeAccess();
    streamed(answerStream(3020 + HIDDEN));

    await callStreamed(build(access));

    expect(access.finalizeCredit).toHaveBeenCalledTimes(1);
    expect(access.finalizeCredit.mock.calls[0]?.[1]).toEqual(BILLED);
    expect(access.recordUnbilledThinking).not.toHaveBeenCalled();
  });

  it('takes the last usage frame of a stream that repeats it, never the sum', async () => {
    const access = makeAccess();
    streamed([
      sse({
        choices: [{ delta: { content: 'ans' } }],
        usage: { prompt_tokens: 3000, completion_tokens: 5, total_tokens: 3005 + HIDDEN },
      }),
      sse({
        choices: [{ delta: { content: 'wer' }, finish_reason: 'stop' }],
        usage: { prompt_tokens: 3000, completion_tokens: 20 + HIDDEN, total_tokens: 3020 + HIDDEN },
      }),
      'data: [DONE]\n\n',
    ]);

    await callStreamed(build(access));

    expect(access.finalizeCredit.mock.calls[0]?.[1]).toMatchObject({
      completionTokens: 20 + HIDDEN,
    });
  });

  it('changes nothing when the reply has no hidden thinking', async () => {
    const access = makeAccess();
    buffered(3020);

    await callBuffered(build(access), 'GEMINI');

    expect(access.finalizeCredit.mock.calls[0]?.[1]).toEqual({
      promptTokens: 3000,
      completionTokens: 20,
      cachedPromptTokens: 0,
      reasoningTokens: 0,
    });
  });

  it('does not bill another provider for a total nothing explains', async () => {
    const access = makeAccess();
    buffered(3020 + HIDDEN);

    await callBuffered(build(access), 'OPENROUTER', undefined, 'some-model');

    expect(access.finalizeCredit.mock.calls[0]?.[1]).toMatchObject({ completionTokens: 20 });
    expect(access.recordUnbilledThinking).not.toHaveBeenCalled();
  });

  it('charges what a stopped stream had already reported', async () => {
    const access = makeAccess();
    const stop = new AbortController();
    streamed(answerStream(3020 + HIDDEN).slice(0, 2), () => {
      stop.abort();
      throw new Error('aborted');
    });

    const response = await callStreamed(build(access), stop.signal);

    expect(response.finishReason).toBe('cancelled');
    expect(access.finalizeCredit.mock.calls[0]?.[1]).toEqual(BILLED);
  });

  it('counts the thinking the user was shown when a stream stops before any usage', async () => {
    const access = makeAccess();
    const stop = new AbortController();
    const thought = 'thinking about it '.repeat(40);
    streamed(
      [
        sse({ choices: [{ delta: { reasoning_content: thought } }] }),
        sse({ choices: [{ delta: { content: 'part' } }] }),
      ],
      () => {
        stop.abort();
        throw new Error('aborted');
      },
    );

    await callStreamed(build(access), stop.signal);

    const settled = access.finalizeCredit.mock.calls[0]?.[1] as { completionTokens: number };
    expect(settled.completionTokens).toBeGreaterThan(thought.length / 8);
  });

  it('keeps the thinking of a buffered reply with no answer as the platform cost', async () => {
    const access = makeAccess();
    httpRequest.mockImplementation(async (options: { url: string }) =>
      options.url.includes('/internal/connectors/config')
        ? connector
        : {
            ok: true,
            status: 200,
            data: {
              choices: [{ message: { content: '' }, finish_reason: 'length' }],
              usage: { prompt_tokens: 3000, completion_tokens: 0, total_tokens: 3000 + HIDDEN },
            },
          },
    );

    await callBuffered(build(access), 'GEMINI');

    expect(access.finalizeCredit.mock.calls[0]?.[1]).toMatchObject({ completionTokens: 0 });
    expect(access.recordUnbilledThinking).toHaveBeenCalledWith(
      expect.objectContaining({ thinkingTokens: HIDDEN, answered: false }),
    );
  });

  it('sends the held output limit, so thinking cannot run past the money held', async () => {
    const access = createFakePaygAccessControl({ maxOutputTokens: 9_000 });
    buffered(3020);

    await callBuffered(build(access), 'GEMINI');
    await callBuffered(build(makeAccess()), 'GEMINI');

    const caps = httpRequest.mock.calls
      .map((call) => (call[0] as { body?: { max_tokens?: number } }).body?.max_tokens)
      .filter((cap) => cap !== undefined);
    expect(caps).toEqual([9_000, 16_384]);
  });

  it.each([
    ['keeps a shorter limit the thread set', { metered: true }, 700, 700],
    ['holds a longer one to the money held', { metered: true }, 30_000, 16_384],
    ['leaves an unmetered call to the model', { metered: false }, null, undefined],
  ])('%s', async (_label, options, maxTokens, expected) => {
    buffered(3020);

    await build(createFakePaygAccessControl(options)).callProvider(
      'GEMINI',
      'gemini-3-flash-preview',
      context(),
      Date.now(),
      false,
      { maxTokens } as never,
    );

    const sent = httpRequest.mock.calls.map(
      (call) => call[0] as { body?: Record<string, unknown> },
    );
    expect(sent.find((call) => call.body?.['messages'])?.body?.['max_tokens']).toBe(expected);
  });
});

describe('Grok reasoning is charged once, beside or inside the completion (ADR-357)', () => {
  const grokUsage = (completion: number) => ({
    prompt_tokens: 32,
    completion_tokens: completion,
    total_tokens: 135,
    completion_tokens_details: { reasoning_tokens: 94 },
  });

  it.each([9, 103])('settles 103 output tokens when completion says %s', async (completion) => {
    const access = makeAccess();
    const usage = grokUsage(completion);
    httpRequest.mockImplementation(async (options: { url: string }) =>
      options.url.includes('/internal/connectors/config')
        ? connector
        : {
            ok: true,
            status: 200,
            data: { choices: [{ message: { content: 'answer' }, finish_reason: 'stop' }], usage },
          },
    );
    await callBuffered(build(access), 'GROK');

    streamed([
      sse({ choices: [{ delta: { content: 'answer' }, finish_reason: 'stop' }] }),
      sse({ choices: [], usage }),
      'data: [DONE]\n\n',
    ]);
    await build(access).streamModelForLane(
      'GROK',
      'grok-4.3',
      context(),
      Date.now(),
      undefined,
      lane(),
    );

    expect(access.finalizeCredit).toHaveBeenCalledTimes(2);
    for (const call of access.finalizeCredit.mock.calls) {
      expect(call[1]).toMatchObject({ completionTokens: 103, reasoningTokens: 94 });
    }
  });
});

describe('Perplexity deep research states thinking outside its total (ADR-357)', () => {
  // The sample reply on docs.perplexity.ai: the flat `reasoning_tokens` is in neither count.
  const usage = {
    prompt_tokens: 19,
    completion_tokens: 498,
    total_tokens: 517,
    citation_tokens: 10_175,
    reasoning_tokens: 95_305,
  };

  it('settles it once, buffered and streamed', async () => {
    const access = makeAccess();
    httpRequest.mockImplementation(async (options: { url: string }) =>
      options.url.includes('/internal/connectors/config')
        ? connector
        : {
            ok: true,
            status: 200,
            data: { choices: [{ message: { content: 'answer' }, finish_reason: 'stop' }], usage },
          },
    );
    await callBuffered(build(access), 'PERPLEXITY', undefined, 'sonar-deep-research');

    streamed([
      sse({ choices: [{ delta: { content: 'ans' } }], usage }),
      sse({ choices: [{ delta: { content: 'wer' }, finish_reason: 'stop' }], usage }),
      'data: [DONE]\n\n',
    ]);
    await build(access).streamModelForLane(
      'PERPLEXITY',
      'sonar-deep-research',
      context(),
      Date.now(),
      undefined,
      lane(),
    );

    expect(access.finalizeCredit).toHaveBeenCalledTimes(2);
    for (const call of access.finalizeCredit.mock.calls) {
      expect(call[1]).toMatchObject({
        promptTokens: 19,
        completionTokens: 95_803,
        reasoningTokens: 95_305,
      });
    }
  });
});

describe('a reply that failed (ADR-250: nobody pays for no answer)', () => {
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

describe('native generateContent', () => {
  it('keeps thinking inside the billed completion once', async () => {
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

describe('internal generate', () => {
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

  it('charges the thinking of a user call', async () => {
    const access = makeAccess();
    buffered(3020 + HIDDEN);

    await manager(access).generateOnce(args());

    expect(access.finalizeCredit.mock.calls[0]?.[1]).toEqual(BILLED);
    expect(access.recordUnbilledThinking).not.toHaveBeenCalled();
  });

  it('charges the thinking of a streamed user call', async () => {
    const access = makeAccess();
    streamed(answerStream(3020 + HIDDEN));

    await manager(access).generateOnceStream(args(), {
      signal: new AbortController().signal,
      onActivity: vi.fn(),
    });

    expect(access.finalizeCredit).toHaveBeenCalledTimes(1);
    expect(access.finalizeCredit.mock.calls[0]?.[1]).toEqual(BILLED);
  });

  it('hands a caller-settled pick its thinking to charge, and charges nothing itself', async () => {
    const access = makeAccess();
    Object.assign(access, { assertCanUseHighlightPick: vi.fn().mockResolvedValue(undefined) });
    buffered(3020 + HIDDEN);

    const response = await manager(access).generateOnce(
      args({
        surface: PaygSurface.HIGHLIGHT_MODELS,
        settlement: InternalGenerateSettlement.CALLER,
      }),
    );

    expect(response.settlement?.usage).toEqual(BILLED);
    expect(response).not.toHaveProperty('unreportedOutputTokens');
    expect(access.finalizeCredit).not.toHaveBeenCalled();
    expect(access.recordUsage).not.toHaveBeenCalled();
    expect(access.recordUnbilledThinking).not.toHaveBeenCalled();
  });

  it('charges no user for a platform-paid call, and tells its caller every billed token', async () => {
    const access = makeAccess();
    buffered(3020 + HIDDEN);

    const response = await manager(access).generateOnce(
      args({ surface: PaygSurface.HIGHLIGHT_MODELS, platformPaid: true }),
    );

    expect((response.outputTokens ?? 0) + (response.unreportedOutputTokens ?? 0)).toBe(20 + HIDDEN);
    expect(access.reserveCredit).not.toHaveBeenCalled();
    expect(access.recordUnbilledThinking).not.toHaveBeenCalled();
  });
});
