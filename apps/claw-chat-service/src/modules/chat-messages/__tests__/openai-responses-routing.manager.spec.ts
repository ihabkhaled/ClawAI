import { type Mock, vi } from 'vitest';
// gpt-5.6+ refuses function tools on /chat/completions, so those turns go to
// /responses. This is the manager boundary: which URL a call hits, what it sends,
// and that nothing else moved.

import { ChatExecutionManager } from '../managers/chat-execution.manager';
import type { ContextAssemblyManager } from '../managers/context-assembly.manager';
import type { QualityCheckManager } from '../managers/quality-check.manager';
import type { JudgeRefereeManager } from '../managers/judge-referee.manager';
import type { ChatStreamService } from '../services/chat-stream.service';
import type { LocalModelSelectionService } from '../services/local-model-selection.service';
import type { AccessControlService } from '../services/access-control.service';
import type { AssembledContext } from '../types/context.types';
import type { ExecutionOptions } from '../types/execution-options.types';
import type { ToolDefinitionDto } from '../dto/runtime-v2.dto';
import { ProviderToolDialect, ToolChoiceMode } from '../../../common/enums';
import type { OpenAiChatRequest } from '../types/execution.types';
import { createFakePaygAccessControl } from './helpers/fake-payg-access-control.helper';
import {
  normalizeToolCalls,
  toToolTurnCall,
  translateToolCatalog,
} from '../utilities/provider-tool-translation.utility';
import { ProviderStreamReader } from '../utilities/provider-stream-reader.utility';
import { needsOpenAiResponsesApi } from '../utilities/openai-responses-route.utility';

vi.mock('../clients/model-exposure.client', () => ({
  ModelExposureClient: vi.fn(function () {
    return { isExposed: vi.fn().mockResolvedValue(true) };
  }),
}));
vi.mock('../../../common/utilities', () => ({
  httpRequest: vi.fn(),
  buildInterServiceAuthHeader: (): string => 'Service responses-routing-spec-token',
  recordGet: <T>(record: Record<string, T> | undefined | null, key: string): T | undefined =>
    !record ? undefined : (Object.entries(record).find(([k]) => k === key)?.[1] as T | undefined),
}));

const { httpRequest } = (await vi.importMock('../../../common/utilities')) as { httpRequest: Mock };
const { appConfigGet } = vi.hoisted(() => ({ appConfigGet: vi.fn() }));
vi.mock('../../../app/config/app.config', () => ({ AppConfig: { get: appConfigGet } }));

const BASE_URL = 'https://api.openai.com/v1';

const FILES: ToolDefinitionDto = {
  schemaVersion: '2.0',
  name: 'workspace.files',
  version: '2.0.0',
  description: 'Reads files.',
  operations: ['read'],
  riskClasses: ['inspect'],
  targetIds: ['target:workspace'],
  inputSchema: { type: 'object', properties: { path: { type: 'string' } }, required: [] },
} as unknown as ToolDefinitionDto;

const makeContext = (extra: Partial<AssembledContext> = {}): AssembledContext =>
  ({
    userId: 'user-1',
    systemPrompt: null,
    threadMessages: [{ id: 'msg-1', threadId: 'thread-1', role: 'USER', content: 'read main.ts' }],
    memories: [],
    contextPackItems: [],
    fileContents: [],
    workspaceCitations: [],
    tokenBudget: 4096,
    ...extra,
  }) as unknown as AssembledContext;

const plain: ExecutionOptions = { fastPathEnabled: false, applyShortResponseConstraint: false };
const withTools = (overrides: Partial<ExecutionOptions> = {}): ExecutionOptions => ({
  ...plain,
  toolCatalog: [FILES],
  ...overrides,
});

const REASONING = { type: 'reasoning', id: 'rs_1', summary: [], encrypted_content: 'opaque' };

const responsesToolReply = {
  id: 'resp_1',
  status: 'completed',
  output: [
    REASONING,
    {
      type: 'function_call',
      id: 'fc_1',
      call_id: 'call_1',
      name: 'workspace_files',
      arguments: JSON.stringify({
        operation: 'read',
        targetId: 'target:workspace',
        arguments: { path: 'main.ts' },
      }),
    },
  ],
  usage: {
    input_tokens: 100,
    output_tokens: 20,
    total_tokens: 120,
    input_tokens_details: { cached_tokens: 10, cache_write_tokens: 40 },
  },
};

const responsesTextReply = {
  id: 'resp_2',
  status: 'completed',
  output: [{ type: 'message', content: [{ type: 'output_text', text: 'It exports main.' }] }],
  usage: { input_tokens: 130, output_tokens: 5, total_tokens: 135 },
};

const chatReply = {
  id: 'chatcmpl-1',
  choices: [{ index: 0, message: { role: 'assistant', content: 'done' }, finish_reason: 'stop' }],
  usage: { prompt_tokens: 12, completion_tokens: 8, total_tokens: 20 },
};

let accessControl: ReturnType<typeof createFakePaygAccessControl>;

const buildManager = (): ChatExecutionManager =>
  new ChatExecutionManager(
    {
      buildPromptString: vi.fn().mockReturnValue('user prompt'),
      buildChatMessages: vi.fn().mockReturnValue([{ role: 'user', content: 'read main.ts' }]),
      buildGeminiChatMessages: vi.fn().mockReturnValue([{ role: 'user', content: 'hi' }]),
    } as unknown as ContextAssemblyManager,
    {
      checkResponseQuality: vi.fn().mockReturnValue({ score: 0.9, reasons: [] }),
      shouldReRoute: vi.fn().mockReturnValue({ shouldReRoute: false }),
    } as unknown as QualityCheckManager,
    {
      setExecutionManager: vi.fn(),
      shouldActivate: vi.fn().mockReturnValue(false),
      evaluate: vi.fn(),
      buildMetadata: vi.fn().mockReturnValue({}),
    } as unknown as JudgeRefereeManager,
    {
      emitRouterStarted: vi.fn(),
      emitProviderSelected: vi.fn(),
      emitResponseStreaming: vi.fn(),
      startResponseProgressHeartbeat: vi.fn().mockReturnValue(vi.fn()),
      emitFallbackAttempt: vi.fn(),
      emitError: vi.fn(),
    } as unknown as ChatStreamService,
    { run: vi.fn() } as any,
    accessControl as unknown as AccessControlService,
    { uploadFile: vi.fn(), getCachedOrUpload: vi.fn() } as any,
    {
      resolveDefaultModel: vi.fn().mockResolvedValue('qwen3:1.7b'),
      resolveModelList: vi.fn().mockResolvedValue([]),
    } as unknown as LocalModelSelectionService,
  );

describe('OpenAI Responses routing', () => {
  let manager: ChatExecutionManager;

  beforeEach(() => {
    vi.clearAllMocks();
    httpRequest.mockReset();
    appConfigGet.mockReturnValue({
      OLLAMA_GENERATE_TIMEOUT_MS: 10_000,
      CONNECTOR_SERVICE_URL: 'http://connector:4011',
      CHAT_NATIVE_TOOL_CALLING_ENABLED: true,
      CHAT_TOOL_CATALOG_MAX_BYTES: 262_144,
    });
    accessControl = createFakePaygAccessControl();
    manager = buildManager();
  });

  // The connector lookup (a GET) and the provider POST, told apart by URL.
  const reply = (provider: string, ...bodies: unknown[]): void => {
    const queue = [...bodies];
    httpRequest.mockImplementation(async (request: { url: string }) => ({
      ok: true,
      status: 200,
      data: request.url.startsWith(BASE_URL)
        ? queue.shift()
        : { provider, apiKey: 'test-key', baseUrl: BASE_URL },
    }));
  };

  const providerCalls = (): { url: string; body: any }[] =>
    httpRequest.mock.calls.map(([request]) => request).filter((r) => r.url.startsWith(BASE_URL));

  const call = (
    provider: string,
    model: string,
    options: ExecutionOptions,
    context = makeContext(),
  ) =>
    manager.callProvider(
      provider,
      model,
      context,
      Date.now(),
      false,
      undefined,
      'MANUAL_MODEL',
      options,
    );

  it('sends a gpt-6 tool turn to /responses and reads the tool call and usage back', async () => {
    reply('OPENAI', responsesToolReply);

    const result = await call('OPENAI', 'gpt-6-sol', withTools());

    const [sent] = providerCalls();
    expect(sent?.url).toBe(`${BASE_URL}/responses`);
    expect(sent?.body.messages).toBeUndefined();
    expect(sent?.body.store).toBe(false);
    expect(sent?.body.tools[0]).toMatchObject({
      type: 'function',
      name: 'workspace_files',
      strict: false,
    });
    expect(result.toolCalls?.[0]).toMatchObject({ callId: 'call_1', toolName: 'workspace.files' });
    expect(result.finishedForTools).toBe(true);
    expect(result).toMatchObject({
      inputTokens: 100,
      outputTokens: 20,
      cachedPromptTokens: 10,
      cacheCreationPromptTokens: 40,
    });
  });

  it('replays the reasoning, the call and its result on the follow-up round', async () => {
    reply('OPENAI', responsesToolReply, responsesTextReply);

    const first = await call('OPENAI', 'gpt-6-sol', withTools());
    const second = await call(
      'OPENAI',
      'gpt-6-sol',
      // The cap round: tools still offered, none may be called.
      withTools({ toolChoice: ToolChoiceMode.NONE }),
      makeContext({
        toolTurns: [
          {
            assistantText: first.content,
            calls: (first.toolCalls ?? []).map(toToolTurnCall),
            results: [{ callId: 'call_1', content: 'export main', isError: false }],
          },
        ],
      }),
    );

    const sent = providerCalls()[1];
    expect(sent?.url).toBe(`${BASE_URL}/responses`);
    expect(sent?.body.tool_choice).toBe('none');
    expect(sent?.body.input.slice(1)).toEqual([
      REASONING,
      expect.objectContaining({ type: 'function_call', call_id: 'call_1' }),
      { type: 'function_call_output', call_id: 'call_1', output: 'export main' },
    ]);
    expect(second.content).toBe('It exports main.');
  });

  it('replays interleaved reasoning and calls in the order the model produced them', async () => {
    const [reasoning, functionCall] = responsesToolReply.output;
    const later = { ...REASONING, id: 'rs_2' };
    reply(
      'OPENAI',
      {
        ...responsesToolReply,
        output: [reasoning, functionCall, later, { ...functionCall, call_id: 'call_2' }],
      },
      responsesTextReply,
    );

    const first = await call('OPENAI', 'gpt-6-sol', withTools());
    await call(
      'OPENAI',
      'gpt-6-sol',
      withTools(),
      makeContext({
        toolTurns: [
          {
            assistantText: '',
            calls: (first.toolCalls ?? []).map(toToolTurnCall),
            results: [
              { callId: 'call_1', content: 'a', isError: false },
              { callId: 'call_2', content: 'b', isError: false },
            ],
          },
        ],
      }),
    );

    const input = providerCalls()[1]?.body.input.slice(1) as { type: string; id?: string }[];
    expect(input.map((item) => item.id ?? item.type)).toEqual([
      'rs_1',
      'function_call',
      'rs_2',
      'function_call',
      'function_call_output',
      'function_call_output',
    ]);
  });

  it('keeps a follow-up that dropped the catalog on /responses', async () => {
    reply('OPENAI', responsesTextReply);

    await call(
      'OPENAI',
      'gpt-5.6-terra',
      plain,
      makeContext({
        toolTurns: [
          {
            assistantText: '',
            calls: [{ callId: 'call_1', nativeName: 'workspace_files', arguments: {} }],
            results: [{ callId: 'call_1', content: 'ok', isError: false }],
          },
        ],
      }),
    );

    expect(providerCalls()[0]?.url).toBe(`${BASE_URL}/responses`);
    expect(providerCalls()[0]?.body.tools).toBeUndefined();
  });

  it('releases the credit hold when a 200 reply says the response failed', async () => {
    reply('OPENAI', {
      id: 'resp_3',
      status: 'failed',
      error: { code: 'server_error', message: 'The model failed.' },
      output: [],
    });

    await expect(call('OPENAI', 'gpt-6-sol', withTools())).rejects.toThrow('The model failed.');

    expect(accessControl.releaseCredit).toHaveBeenCalledTimes(1);
    expect(accessControl.finalizeCredit).not.toHaveBeenCalled();
  });

  it.each([
    ['OPENAI', 'gpt-4o-mini'],
    ['OPENAI', 'gpt-5.5'],
    ['GEMINI', 'gemini-3-pro'],
    ['DEEPSEEK', 'deepseek-chat'],
  ])('leaves a %s %s tool turn on /chat/completions', async (provider, model) => {
    reply(provider, chatReply);

    await call(provider, model, withTools());

    const [sent] = providerCalls();
    expect(sent?.url).toBe(`${BASE_URL}/chat/completions`);
    expect(sent?.body.messages).toBeDefined();
    expect(sent?.body.tools).toHaveLength(1);
  });

  it('leaves a gpt-6 turn without tools on /chat/completions', async () => {
    reply('OPENAI', chatReply);

    await call('OPENAI', 'gpt-6-sol', plain);

    expect(providerCalls()[0]?.url).toBe(`${BASE_URL}/chat/completions`);
  });

  it('puts a catalog over 128 tools on the prompt-JSON lane', async () => {
    reply('OPENAI', chatReply);
    const catalog = Array.from({ length: 129 }, (_, index) => ({
      ...FILES,
      name: `workspace.files${String(index)}`,
    }));

    await call('OPENAI', 'gpt-6-sol', withTools({ toolCatalog: catalog }));

    expect(providerCalls()[0]?.url).toBe(`${BASE_URL}/chat/completions`);
    expect(providerCalls()[0]?.body.tools).toBeUndefined();
  });

  const streamRequest = (
    provider: string,
    model: string,
    executionOptions: ExecutionOptions,
    context = makeContext(),
  ) =>
    (manager as any).resolveStreamCloudRequest({
      provider,
      model,
      context,
      threadSettings: undefined,
      executionOptions,
      baseUrl: BASE_URL,
      apiKey: 'test-key',
      isOllamaConnector: false,
    });

  it('streams a gpt-6 tool turn from /responses with an event translator', async () => {
    const request = await streamRequest('OPENAI', 'gpt-6-sol', withTools());

    expect(request.url).toBe(`${BASE_URL}/responses`);
    expect(request.body).toMatchObject({ stream: true, store: false });
    expect(request.translateEvent).toBeTypeOf('function');
  });

  const sse = (events: unknown[]): string =>
    events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join('');

  it('streams two rounds: reasoning and call out, then both back with the result', async () => {
    const first = await streamRequest('OPENAI', 'gpt-6-sol', withTools());
    const reader = new ProviderStreamReader(first.protocol, first.translateEvent);
    const [reasoning, functionCall] = responsesToolReply.output;
    const fragments = reader.push(
      sse([
        { type: 'response.output_item.done', output_index: 0, item: reasoning },
        { type: 'response.output_item.added', output_index: 1, item: functionCall },
        { type: 'response.completed', response: responsesToolReply },
      ]),
    );
    const calls = fragments.flatMap((f) => (f.kind === 'tool-calls' ? f.calls : []));
    const catalog = translateToolCatalog([FILES], ProviderToolDialect.OPENAI);
    const normalized = normalizeToolCalls(calls, ProviderToolDialect.OPENAI, catalog.lookup);

    expect(fragments.find((f) => f.kind === 'usage')).toMatchObject({
      promptTokens: 100,
      cachedPromptTokens: 10,
      cacheCreationPromptTokens: 40,
    });
    const second = await streamRequest(
      'OPENAI',
      'gpt-6-sol',
      withTools(),
      makeContext({
        toolTurns: [
          {
            assistantText: '',
            calls: normalized.map(toToolTurnCall),
            results: [{ callId: 'call_1', content: 'export main', isError: false }],
          },
        ],
      }),
    );
    expect(second.url).toBe(`${BASE_URL}/responses`);
    expect(second.body.input.slice(1)).toEqual([
      REASONING,
      expect.objectContaining({ type: 'function_call', call_id: 'call_1' }),
      { type: 'function_call_output', call_id: 'call_1', output: 'export main' },
    ]);
  });

  it.each([
    ['OPENAI', 'gpt-4o-mini', withTools()],
    ['OPENAI', 'gpt-6-sol', plain],
    ['OPENROUTER', 'openai/gpt-6-sol', withTools()],
  ])('streams %s %s from /chat/completions as before', async (provider, model, options) => {
    const request = await streamRequest(provider, model, options);

    expect(request.url).toBe(`${BASE_URL}/chat/completions`);
    expect(request.body.stream_options).toEqual({ include_usage: true });
    expect(request.translateEvent).toBeUndefined();
  });
});

describe('needsOpenAiResponsesApi', () => {
  const body: Pick<OpenAiChatRequest, 'messages' | 'tools'> = {
    messages: [],
    tools: [{ type: 'function', function: { name: 'a', description: '', parameters: {} } }],
  };

  it.each(['gpt-5.6', 'gpt-5.6-sol', 'GPT-6', 'gpt-6-astra', 'gpt-6.2-sol', 'gpt-7', 'gpt-10'])(
    'takes %s',
    (model) => {
      expect(needsOpenAiResponsesApi('OPENAI', model, body)).toBe(true);
    },
  );

  it.each(['gpt-5', 'gpt-5-mini', 'gpt-5.5', 'gpt-4.1', 'gpt-4o', 'gpt-35-turbo', 'o3'])(
    'does not take %s',
    (model) => {
      expect(needsOpenAiResponsesApi('OPENAI', model, body)).toBe(false);
    },
  );

  it('does not take a turn with no tools and no tool history', () => {
    expect(
      needsOpenAiResponsesApi('OPENAI', 'gpt-6', { messages: [{ role: 'user', content: 'hi' }] }),
    ).toBe(false);
  });
});
