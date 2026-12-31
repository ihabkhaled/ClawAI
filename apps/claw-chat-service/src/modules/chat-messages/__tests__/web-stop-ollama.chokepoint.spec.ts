import { createServer, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { resetInternalHostAllowlist } from '@claw/shared-utilities';
import { type Mock, vi } from 'vitest';

import { LaneTimeoutError } from '../../../common/errors';
import { PluginInvokeStatus } from '../enums/plugin-invoke-status.enum';
import { ChatExecutionManager } from '../managers/chat-execution.manager';
import { ConsensusExecutionManager } from '../managers/consensus-execution.manager';
import { MediaFinalStepManager } from '../managers/media-final-step.manager';
import { PluginToolLoopManager } from '../managers/plugin-tool-loop.manager';
import { ProviderCircuitBreakerManager } from '../managers/provider-circuit-breaker.manager';
import { ProviderStreamExecutor } from '../managers/provider-stream-executor.manager';
import { SamplingParameterSupportManager } from '../managers/sampling-parameter-support.manager';
import { StreamCancellationService } from '../services/stream-cancellation.service';
import type { PluginInvokePort } from '../clients/plugin-invoke.port';
import type { ModelOutputLimitClient } from '../clients/model-output-limit.client';
import type { ContextAssemblyManager } from '../managers/context-assembly.manager';
import type { GeminiFilesApiManager } from '../managers/gemini-files-api.manager';
import type { JudgeRefereeManager } from '../managers/judge-referee.manager';
import type { QualityCheckManager } from '../managers/quality-check.manager';
import type { SearchFirstManager } from '../managers/search-first.manager';
import type { AccessControlService } from '../services/access-control.service';
import type { ChatStreamService } from '../services/chat-stream.service';
import type { AssembledContext } from '../types/context.types';
import { createFakePaygAccessControl } from './helpers/fake-payg-access-control.helper';

// 2026-11-30: the web Stop aborted cloud streams, llama.cpp streams and native
// Gemini calls, but no call to local Ollama or Ollama Cloud: those two never
// registered with StreamCancellationService, so Stop answered cancelled:false,
// the model kept generating and the whole answer was billed. This drives the
// real chokepoint, the real Stop registry, the real stream executor and the
// real httpRequest against a local server. No other address is reachable.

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
const { appConfigGet } = vi.hoisted(() => ({ appConfigGet: vi.fn() }));
vi.mock('../../../app/config/app.config', () => ({ AppConfig: { get: appConfigGet } }));

/** The Ollama Cloud host the connector answers with; the fetch guard maps it to the local server. */
const CLOUD_HOST = 'ollama-cloud.invalid';
/** How long the fake model keeps generating when nobody aborts it. */
const GENERATES_FOR_MS = 1_500;
const THREAD = 'thread-1';
const PROMPT = 'Explain how a write-ahead log makes a database crash safe, with an example.';
const ANSWER = 'A write-ahead log records every change before it is applied. '.repeat(20);

const FIRST_WORDS = 'First words of the answer. '.repeat(24).trim();

type ModelCall = { path: string; closedByCaller: boolean; answered: boolean };
type Reply = { afterMs: number; body: Record<string, unknown> };

const generateReply = (text: string): Record<string, unknown> => ({
  model: 'qwen3:4b',
  response: text,
  done: true,
  done_reason: 'stop',
  promptEvalCount: 40,
  evalCount: 200,
});
const cloudReply = (
  content: string,
  toolCalls?: readonly Record<string, unknown>[],
): Record<string, unknown> => ({
  model: 'glm-5.3',
  message: {
    role: 'assistant',
    content,
    ...(toolCalls === undefined ? {} : { tool_calls: toolCalls }),
  },
  done: true,
  done_reason: 'stop',
  prompt_eval_count: 40,
  eval_count: 200,
});

function defaultReply(path: string): Record<string, unknown> {
  if (path.endsWith('/generate')) {
    return generateReply(ANSWER);
  }
  return path.endsWith('/chat/completions')
    ? {
        choices: [{ message: { content: ANSWER }, finish_reason: 'stop' }],
        usage: { prompt_tokens: 40, completion_tokens: 200 },
      }
    : cloudReply(ANSWER);
}

let server: Server;
let origin: string;
let calls: ModelCall[];
/** One entry per model request, in order; when none is left the model "generates" for a while. */
let replies: Reply[];
const realFetch = globalThis.fetch;

beforeAll(async () => {
  server = createServer((request, response) => {
    let received = '';
    request.on('data', (chunk: Buffer) => {
      received += chunk.toString('utf8');
    });
    const path = request.url ?? '';
    const answer = (): void => handle(path, received, response);
    request.on('end', answer);
  });
  const handle = (path: string, received: string, response: ServerResponse): void => {
    const send = (body: Record<string, unknown>): void => {
      response.writeHead(200, { 'Content-Type': 'application/json' });
      response.end(JSON.stringify(body));
    };
    if (path.includes('/internal/connectors/config')) {
      send({ provider: 'OLLAMA', baseUrl: `http://${CLOUD_HOST}/api`, apiKey: 'k' });
      return;
    }
    if (path.includes('/internal/connectors/models-snapshot')) {
      send({ models: [] });
      return;
    }
    const call: ModelCall = { path, closedByCaller: false, answered: false };
    calls.push(call);
    if (path.endsWith('/chat/completions') && received.includes('"stream":true')) {
      // An OpenAI stream that sends its first words at once and then keeps generating.
      response.writeHead(200, { 'Content-Type': 'text/event-stream' });
      // Past the reasoning splitter's 512-character hold, so the text reaches the lane at once.
      const first = { choices: [{ delta: { content: FIRST_WORDS } }] };
      response.write(`data: ${JSON.stringify(first)}\n\n`);
      const finish = setTimeout(() => {
        call.answered = true;
        response.end('data: [DONE]\n\n');
      }, GENERATES_FOR_MS);
      response.on('close', () => {
        if (!response.writableEnded) {
          call.closedByCaller = true;
          clearTimeout(finish);
        }
      });
      return;
    }
    const reply = replies.shift() ?? {
      afterMs: GENERATES_FOR_MS,
      body: defaultReply(path),
    };
    const timer = setTimeout(() => {
      call.answered = true;
      send(reply.body);
    }, reply.afterMs);
    response.on('close', () => {
      if (!response.writableEnded) {
        call.closedByCaller = true;
        clearTimeout(timer);
      }
    });
  };
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  origin = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
  // Declared as a deployment declares them: httpRequest's host allowlist is read once from the environment.
  vi.stubEnv('CONNECTOR_SERVICE_URL', origin);
  vi.stubEnv('OLLAMA_SERVICE_URL', origin);
  resetInternalHostAllowlist();
  vi.stubGlobal('fetch', (input: URL | string, init?: RequestInit) => {
    const url = new URL(String(input));
    if (url.host === CLOUD_HOST) {
      return realFetch(`${origin}${url.pathname}${url.search}`, init);
    }
    if (url.origin !== origin) {
      return Promise.reject(new Error(`test refuses to call ${url.host}`));
    }
    return realFetch(url, init);
  });
});

afterAll(async () => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  resetInternalHostAllowlist();
  server.closeAllConnections();
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

beforeEach(() => {
  calls = [];
  replies = [];
  ProviderCircuitBreakerManager.resetAll();
  SamplingParameterSupportManager.forgetAll();
  appConfigGet.mockReturnValue({
    CONNECTOR_SERVICE_URL: origin,
    OLLAMA_SERVICE_URL: origin,
    OLLAMA_GENERATE_TIMEOUT_MS: 10_000,
    OLLAMA_KEEP_ALIVE: '5m',
    OLLAMA_TOOL_LOOP_MAX_ITERATIONS: 4,
    OLLAMA_TOOL_LOOP_TOTAL_TIMEOUT_MS: 20_000,
    INTER_SERVICE_AUTH_TOKEN: 't'.repeat(32),
    ENABLE_GEMINI_FILES_API: false,
    ENABLE_ANTHROPIC_NATIVE_PDF: false,
    CHAT_NATIVE_TOOL_CALLING_ENABLED: true,
    CHAT_TOOL_CATALOG_MAX_BYTES: 100_000,
  });
});

/** The real registry over an in-memory Redis: a published Stop reaches this replica's subscription. */
async function realStopRegistry(): Promise<StreamCancellationService> {
  const keys = new Map<string, string>();
  let deliver: (channel: string, payload: string) => void = () => {};
  const redis = {
    set: async (key: string, value: string) => {
      keys.set(key, value);
      return 'OK';
    },
    del: async (key: string) => (keys.delete(key) ? 1 : 0),
    eval: async (_script: string, _count: number, channel: string, payload: string) => {
      deliver(channel, payload);
      return 1;
    },
  };
  const service = new StreamCancellationService(
    redis as never,
    {
      subscribe: async () => {},
      onMessage: (handler: (channel: string, payload: string) => void) => {
        deliver = handler;
      },
      onReady: () => {},
    } as never,
  );
  await service.onModuleInit();
  return service;
}

function fakeStreamService(spies: Map<PropertyKey, Mock>): ChatStreamService {
  return new Proxy(
    {},
    {
      get: (_target, property) => {
        if (property === 'startResponseProgressHeartbeat') {
          return () => () => {};
        }
        const existing = spies.get(property) ?? vi.fn();
        spies.set(property, existing);
        return existing;
      },
    },
  ) as unknown as ChatStreamService;
}

type Harness = {
  manager: ChatExecutionManager;
  access: ReturnType<typeof createFakePaygAccessControl>;
  stop: StreamCancellationService;
  events: Map<PropertyKey, Mock>;
};

async function build(loops: { plugin?: PluginToolLoopManager } = {}): Promise<Harness> {
  const access = createFakePaygAccessControl();
  const stop = await realStopRegistry();
  const events = new Map<PropertyKey, Mock>();
  const streamService = fakeStreamService(events);
  const manager = new ChatExecutionManager(
    {
      buildPromptString: vi.fn().mockReturnValue('a prompt'),
      buildChatMessages: vi.fn().mockReturnValue([{ role: 'user', content: PROMPT }]),
      buildGeminiChatMessages: vi.fn().mockReturnValue([{ role: 'user', content: PROMPT }]),
    } as unknown as ContextAssemblyManager,
    {
      checkResponseQuality: vi.fn().mockReturnValue({ score: 0.9, reasons: [] }),
      shouldReRoute: vi.fn().mockReturnValue({ shouldReRoute: false }),
    } as unknown as QualityCheckManager,
    {
      setExecutionManager: vi.fn(),
      shouldActivate: vi.fn().mockReturnValue(false),
    } as unknown as JudgeRefereeManager,
    streamService,
    {
      run: vi.fn().mockImplementation(async (_query: string, context: unknown) => ({
        context,
        outcome: { applied: false, results: [], runId: null, warning: null },
      })),
    } as unknown as SearchFirstManager,
    access as unknown as AccessControlService,
    {} as unknown as GeminiFilesApiManager,
    { resolveModelList: async () => ['qwen3:4b'] } as never,
    new ProviderStreamExecutor(streamService),
    stop,
    undefined,
    undefined,
    undefined,
    {
      find: vi.fn().mockResolvedValue(undefined),
      record: vi.fn().mockResolvedValue(undefined),
    } as unknown as ModelOutputLimitClient,
    undefined,
    undefined,
    undefined,
    undefined,
    loops.plugin,
  );
  return { manager, access, stop, events };
}

const makeContext = (overrides: Partial<AssembledContext> = {}): AssembledContext =>
  ({
    userId: 'user-1',
    systemPrompt: null,
    threadMessages: [{ id: 'm1', threadId: THREAD, role: 'USER', content: PROMPT, metadata: null }],
    memories: [],
    contextPackItems: [],
    fileContents: [],
    workspaceCitations: [],
    researchEvidence: [],
    researchRequested: false,
    tokenBudget: 4096,
    ...overrides,
  }) as unknown as AssembledContext;

const singleChat = (
  harness: Harness,
  provider: string,
  model: string,
  context: AssembledContext = makeContext(),
): ReturnType<ChatExecutionManager['execute']> =>
  harness.manager.execute(
    {
      messageId: 'm1',
      threadId: THREAD,
      selectedProvider: provider,
      selectedModel: model,
      routingMode: 'MANUAL_MODEL',
      fallbackChain: [{ provider: 'OPENAI', model: 'gpt-4o' }],
      timestamp: new Date().toISOString(),
    },
    context,
  );

const modelCallArrives = (count = 1): Promise<void> =>
  vi.waitFor(() => expect(calls).toHaveLength(count), { timeout: 5_000, interval: 10 });

/** The provider request is closed by us, long before the model would have finished. */
const requestClosed = (index = 0): Promise<void> =>
  vi.waitFor(() => expect(calls.at(index)?.closedByCaller).toBe(true), {
    timeout: GENERATES_FOR_MS - 500,
    interval: 10,
  });

/** Stop's billing for a request the model already had: one hold, finalized once on the prompt alone. */
function expectBilledOnceOnThePrompt(harness: Harness): void {
  expect(harness.access.reserveCredit).toHaveBeenCalledTimes(1);
  expect(harness.access.finalizeCredit).toHaveBeenCalledTimes(1);
  expect(harness.access.releaseCredit).not.toHaveBeenCalled();
  const usage = harness.access.finalizeCredit.mock.calls[0]?.[1] as {
    promptTokens: number;
    completionTokens: number;
  };
  expect(usage.promptTokens).toBeGreaterThan(0);
  expect(usage.completionTokens).toBe(0);
  expect(harness.access.recordUsage).toHaveBeenCalledTimes(1);
  expect(harness.access.recordUsage).toHaveBeenCalledWith(
    expect.objectContaining({ inputTokens: usage.promptTokens, outputTokens: 0 }),
  );
}

describe.each([
  ['local Ollama', 'local-ollama', 'qwen3:4b', '/api/v1/ollama/generate'],
  ['Ollama Cloud', 'OLLAMA', 'glm-5.3', '/api/chat'],
])('web Stop on %s (single chat)', (_label, provider, model, path) => {
  it('closes the model request, ends the turn as cancelled and bills it once', async () => {
    const harness = await build();

    const pending = singleChat(harness, provider, model);
    await modelCallArrives();
    const wasRunning = await harness.stop.cancel(THREAD);

    expect(wasRunning).toBe(true);
    await requestClosed();
    const response = await pending;
    expect(calls[0]?.path).toBe(path);
    expect(response.finishReason).toBe('cancelled');
    expect(response.content).toBe('');
    // No fallback model answers a stopped turn.
    expect(calls).toHaveLength(1);
    expectBilledOnceOnThePrompt(harness);
    expect(harness.stop.isActive(THREAD)).toBe(false);
  });

  it('keeps the replayed part of an answer stopped during the replay, billed for the words shown', async () => {
    const harness = await build();
    replies = [
      {
        afterMs: 0,
        body: provider === 'OLLAMA' ? cloudReply(ANSWER) : generateReply(ANSWER),
      },
    ];

    const pending = singleChat(harness, provider, model);
    await vi.waitFor(() => expect(harness.events.get('emitContentDelta')).toHaveBeenCalled(), {
      timeout: 5_000,
      interval: 5,
    });
    await harness.stop.cancel(THREAD);
    const response = await pending;

    expect(response.finishReason).toBe('cancelled');
    expect(response.content.length).toBeGreaterThan(0);
    expect(response.content.length).toBeLessThan(ANSWER.length);
    expect(ANSWER.startsWith(response.content)).toBe(true);
    // Only the words the user saw are billed, once: never the unshown rest of the whole answer.
    expect(harness.access.finalizeCredit).toHaveBeenCalledTimes(1);
    expect(harness.access.finalizeCredit.mock.calls[0]?.[1]).toMatchObject({
      promptTokens: 40,
      completionTokens: Math.min(200, Math.ceil(response.content.length / 4)),
    });
    expect(harness.access.releaseCredit).not.toHaveBeenCalled();
  });

  it('lets a Compare lane be stopped by the thread Stop while the run holds the key', async () => {
    const harness = await build();
    const run = harness.stop.register(THREAD);
    const lane = new AbortController();

    const pending = harness.manager.streamModelForLane(
      provider,
      model,
      makeContext(),
      Date.now(),
      undefined,
      {
        threadId: THREAD,
        messageId: `group-1:${provider}:${model}`,
        laneId: `group-1:${provider}:${model}`,
        parallelGroupId: 'group-1',
        abortSignal: lane.signal,
      },
    );
    await modelCallArrives();
    await harness.stop.cancel(THREAD);

    await requestClosed();
    await expect(pending).resolves.toMatchObject({ finishReason: 'cancelled' });
    expect(run.signal.aborted).toBe(true);
    expectBilledOnceOnThePrompt(harness);
  });

  it('still releases a lane that ran out of its own time as TIMEOUT', async () => {
    const harness = await build();
    const lane = new AbortController();

    const pending = harness.manager.streamModelForLane(
      provider,
      model,
      makeContext(),
      Date.now(),
      undefined,
      {
        threadId: THREAD,
        messageId: 'lane-1',
        laneId: 'lane-1',
        parallelGroupId: 'group-1',
        abortSignal: lane.signal,
      },
    );
    const settled = pending.catch((error: unknown) => error);
    await modelCallArrives();
    lane.abort(new LaneTimeoutError(25));

    await requestClosed();
    await expect(settled).resolves.toBeInstanceOf(Error);
    expect(harness.access.finalizeCredit).not.toHaveBeenCalled();
    expect(harness.access.releaseCredit).toHaveBeenCalledTimes(1);
    expect(harness.access.releaseCredit.mock.calls[0]?.[1]).toBe('TIMEOUT');
  });

  it('stops a buffered call (a lab, a judge) while another step holds the key', async () => {
    const harness = await build();
    harness.stop.register(THREAD);

    const pending = harness.manager.callProvider(provider, model, makeContext(), Date.now(), false);
    await modelCallArrives();
    await harness.stop.cancel(THREAD);

    await requestClosed();
    await expect(pending).resolves.toMatchObject({ finishReason: 'cancelled', content: '' });
    expectBilledOnceOnThePrompt(harness);
  });

  it('stops a buffered call that nothing else holds the key for, and gives the key back', async () => {
    const harness = await build();

    const pending = harness.manager.callProvider(provider, model, makeContext(), Date.now(), false);
    await modelCallArrives();
    const wasRunning = await harness.stop.cancel(THREAD);

    expect(wasRunning).toBe(true);
    await requestClosed();
    await expect(pending).resolves.toMatchObject({ finishReason: 'cancelled' });
    expectBilledOnceOnThePrompt(harness);
    expect(harness.stop.isActive(THREAD)).toBe(false);
  });
});

const PLUGIN_TOOL = {
  nativeName: 'plugin_web-fetch_fetch_page',
  installId: '11111111-1111-4111-8111-111111111111',
  pluginSlug: 'web-fetch',
  toolName: 'fetch_page',
  title: 'Fetch a page',
  description: 'Reads one public web page.',
  inputSchema: { type: 'object', properties: { url: { type: 'string' } } },
  riskLevel: 'READ',
};

function pluginLoop(invoke: Mock): PluginToolLoopManager {
  return new PluginToolLoopManager({
    resolve: vi.fn().mockResolvedValue({
      tools: [PLUGIN_TOOL],
      systemBlock: 'Use the plugin.',
      limits: { maxRounds: 3, maxCallsPerTurn: 6, timeoutMs: 30_000 },
      notices: [],
    }),
    invoke,
  } as unknown as PluginInvokePort);
}

const withPlugins = (): AssembledContext =>
  makeContext({
    pluginRefs: [{ installId: PLUGIN_TOOL.installId, label: 'Web fetch' }],
  } as Partial<AssembledContext>);

describe.each([
  ['local Ollama', 'local-ollama', 'qwen3:4b'],
  ['Ollama Cloud', 'OLLAMA', 'glm-5.3'],
])('web Stop on a %s turn that uses @mentioned plugins (buffered)', (_label, provider, model) => {
  it('closes the model request of the round in flight', async () => {
    const harness = await build({ plugin: pluginLoop(vi.fn()) });

    const pending = singleChat(harness, provider, model, withPlugins());
    await modelCallArrives();
    const wasRunning = await harness.stop.cancel(THREAD);

    expect(wasRunning).toBe(true);
    await requestClosed();
    await expect(pending).resolves.toMatchObject({ finishReason: 'cancelled' });
    expect(calls).toHaveLength(1);
    expectBilledOnceOnThePrompt(harness);
    expect(harness.stop.isActive(THREAD)).toBe(false);
  });

  it('asks no further model after a Stop that arrives while a tool is running', async () => {
    let wasRunning: boolean | undefined;
    const harnessRef: { current?: Harness } = {};
    const invoke = vi.fn(async () => {
      wasRunning = await harnessRef.current?.stop.cancel(THREAD);
      return { status: PluginInvokeStatus.OK, content: 'page text' };
    });
    const harness = await build({ plugin: pluginLoop(invoke) });
    harnessRef.current = harness;
    replies = [
      {
        afterMs: 0,
        body: cloudReply('', [
          {
            id: 'call-1',
            function: { name: PLUGIN_TOOL.nativeName, arguments: { url: 'https://example.com' } },
          },
        ]),
      },
    ];

    const response = await singleChat(harness, provider, model, withPlugins());

    expect(wasRunning).toBe(true);
    expect(response.finishReason).toBe('cancelled');
    expect(calls).toHaveLength(1);
    // The first round ran and is billed once; the stopped second round takes no hold.
    expect(harness.access.reserveCredit).toHaveBeenCalledTimes(1);
    expect(harness.access.finalizeCredit).toHaveBeenCalledTimes(1);
    expect(harness.access.releaseCredit).not.toHaveBeenCalled();
  });
});

describe('web Stop on the Ollama Cloud crawled-page tool loop', () => {
  const crawlRetrieval = {
    pages: [{ url: 'https://example.com/a', title: 'A', content: 'Page A text' }],
  };

  it('closes the turn in flight, runs no further turn and settles its hold once', async () => {
    const harness = await build();

    const pending = harness.manager.execute(
      {
        messageId: 'm1',
        threadId: THREAD,
        selectedProvider: 'OLLAMA',
        selectedModel: 'glm-5.3',
        routingMode: 'MANUAL_MODEL',
        timestamp: new Date().toISOString(),
      },
      makeContext(),
      undefined,
      crawlRetrieval as unknown as Parameters<ChatExecutionManager['execute']>[3],
    );
    await modelCallArrives();
    const wasRunning = await harness.stop.cancel(THREAD);

    expect(wasRunning).toBe(true);
    await requestClosed();
    await expect(pending).resolves.toMatchObject({ finishReason: 'cancelled', content: '' });
    expect(calls).toHaveLength(1);
    expectBilledOnceOnThePrompt(harness);
  });
});

// 2026-11-30: the gaps left after the Ollama fix. A Compare lane streaming from another provider could not be
// stopped (it registered only its lane key, which the web Stop cannot name), buffered plugin and lab calls to other
// providers ignored Stop, and the hosted web search inside the crawl loop ran on.
describe('web Stop on other cloud providers', () => {
  const lane = (harness: Harness, signal: AbortSignal) =>
    harness.manager.streamModelForLane('OPENAI', 'gpt-4o', makeContext(), Date.now(), undefined, {
      threadId: THREAD,
      messageId: 'group-1:OPENAI:gpt-4o',
      laneId: 'group-1:OPENAI:gpt-4o',
      parallelGroupId: 'group-1',
      abortSignal: signal,
    });

  it('stops a streaming Compare lane by the thread Stop and bills what it streamed, once', async () => {
    const harness = await build();
    harness.stop.register(THREAD);

    const pending = lane(harness, new AbortController().signal);
    await modelCallArrives();
    await vi.waitFor(() => expect(harness.events.get('emitContentDelta')).toHaveBeenCalled(), {
      timeout: 5_000,
      interval: 5,
    });
    await harness.stop.cancel(THREAD);

    await requestClosed();
    await expect(pending).resolves.toMatchObject({
      finishReason: 'cancelled',
      content: FIRST_WORDS,
    });
    expect(harness.access.finalizeCredit).toHaveBeenCalledTimes(1);
    expect(harness.access.releaseCredit).not.toHaveBeenCalled();
    const usage = harness.access.finalizeCredit.mock.calls[0]?.[1] as {
      promptTokens: number;
      completionTokens: number;
    };
    expect(usage.promptTokens).toBeGreaterThan(0);
    expect(usage.completionTokens).toBeGreaterThan(0);
    expect(harness.access.recordUsage).toHaveBeenCalledTimes(1);
  });

  it('stops a buffered lab call to another provider, billed on the prompt alone', async () => {
    const harness = await build();
    harness.stop.register(THREAD);

    const pending = harness.manager.callProvider(
      'OPENAI',
      'gpt-4o',
      makeContext(),
      Date.now(),
      false,
    );
    await modelCallArrives();
    await harness.stop.cancel(THREAD);

    await requestClosed();
    await expect(pending).resolves.toMatchObject({ finishReason: 'cancelled', content: '' });
    expectBilledOnceOnThePrompt(harness);
  });

  it('stops a buffered plugin turn on another provider, and runs no tool after the Stop', async () => {
    const invoke = vi.fn();
    const harness = await build({ plugin: pluginLoop(invoke) });

    const pending = singleChat(harness, 'OPENAI', 'gpt-4o', withPlugins());
    await modelCallArrives();
    const wasRunning = await harness.stop.cancel(THREAD);

    expect(wasRunning).toBe(true);
    await requestClosed();
    await expect(pending).resolves.toMatchObject({ finishReason: 'cancelled' });
    expect(calls).toHaveLength(1);
    expect(invoke).not.toHaveBeenCalled();
    expectBilledOnceOnThePrompt(harness);
  });

  it('is not stopped by a newer run that only takes the key over', async () => {
    const harness = await build();
    replies = [{ afterMs: 100, body: defaultReply('/chat/completions') }];

    const pending = harness.manager.callProvider(
      'OPENAI',
      'gpt-4o',
      makeContext(),
      Date.now(),
      false,
    );
    await modelCallArrives();
    harness.stop.register(THREAD);

    await expect(pending).resolves.toMatchObject({ content: ANSWER });
  });

  it('aborts the hosted web search of the crawl loop that a Stop arrives in', async () => {
    const harness = await build();
    replies = [
      {
        afterMs: 0,
        body: cloudReply('', [
          { id: 'call-1', function: { name: 'web_search', arguments: { query: 'wal' } } },
        ]),
      },
    ];

    const pending = harness.manager.execute(
      {
        messageId: 'm1',
        threadId: THREAD,
        selectedProvider: 'OLLAMA',
        selectedModel: 'glm-5.3',
        routingMode: 'MANUAL_MODEL',
        timestamp: new Date().toISOString(),
      },
      makeContext(),
      undefined,
      {
        pages: [{ url: 'https://example.com/a', title: 'A', content: 'Page A text' }],
      } as unknown as Parameters<ChatExecutionManager['execute']>[3],
    );
    // The model turn, then the hosted search (research-service is not reachable here).
    await modelCallArrives(2);
    expect(calls[1]?.path).toBe('/api/web_search');
    await harness.stop.cancel(THREAD);

    await requestClosed(1);
    await expect(pending).resolves.toMatchObject({ finishReason: 'cancelled' });
    expect(calls).toHaveLength(2);
  });
});

describe('web Stop on the other Ollama steps of a turn', () => {
  it('closes the Consensus synthesis request, which posts to Ollama itself', async () => {
    const harness = await build();
    const turns = new MediaFinalStepManager(harness.manager, undefined, undefined, harness.stop);
    const consensus = new ConsensusExecutionManager(
      harness.manager,
      {} as never,
      {} as never,
      fakeStreamService(new Map()),
      {} as never,
      harness.access as unknown as AccessControlService,
      { resolveDefaultModel: async () => 'qwen3:4b' } as never,
      turns,
    );
    const synthesize = consensus as unknown as {
      synthesize: (...args: unknown[]) => Promise<unknown>;
    };
    const lanes = ['a', 'b'].map((name) => ({
      provider: 'OLLAMA',
      model: name,
      content: `answer ${name}`,
      latencyMs: 1,
      inputTokens: 1,
      outputTokens: 1,
      status: 'completed',
      errorMessage: null,
    }));

    await turns.runScoped(THREAD, async () => {
      const pending = synthesize.synthesize(PROMPT, lanes, lanes, 'user-1', false, THREAD);
      await modelCallArrives();
      await harness.stop.cancel(THREAD);
      await requestClosed();
      await pending;
    });

    expect(calls[0]?.path).toBe('/api/v1/ollama/generate');
    // The model had the prompt: it counts once, with no output.
    expect(harness.access.recordUsage).toHaveBeenCalledTimes(1);
    expect(harness.access.recordUsage).toHaveBeenCalledWith(
      expect.objectContaining({ outputTokens: 0, model: 'qwen3:4b' }),
    );
  });

  it('sends nothing to the model when the Stop was pressed during research', async () => {
    const harness = await build();
    harness.stop.carryStop(THREAD);

    const response = await singleChat(harness, 'OLLAMA', 'glm-5.3');

    expect(response.finishReason).toBe('cancelled');
    expect(calls).toHaveLength(0);
    // The request never left: the hold is given back, not settled at zero.
    expect(harness.access.finalizeCredit).not.toHaveBeenCalled();
    expect(harness.access.releaseCredit).toHaveBeenCalledTimes(1);
    expect(harness.access.releaseCredit.mock.calls[0]?.[1]).toBe('CANCELLED');
  });

  it('hands a Stop on a vision helper on to the answer it serves', async () => {
    const harness = await build();

    const pending = harness.manager.callProvider(
      'OLLAMA',
      'glm-5.3',
      makeContext({ visionHelperCall: true }),
      Date.now(),
      false,
    );
    await modelCallArrives();
    await harness.stop.cancel(THREAD);
    await requestClosed();
    await pending;
    const answerKey = harness.stop.register(THREAD);

    await vi.waitFor(() => expect(answerKey.signal.aborted).toBe(true), { timeout: 1_000 });
  });

  it('makes no file when Stop ends the writing, and gives the file allowance back', async () => {
    const harness = await build();

    const pending = harness.manager.callProvider(
      'FILE_GENERATION',
      'auto',
      makeContext(),
      Date.now(),
      false,
      undefined,
      'MANUAL_MODEL',
      {
        fastPathEnabled: false,
        applyShortResponseConstraint: false,
        fileWriters: {
          localOnly: true,
          preferred: { provider: 'local-ollama', model: 'qwen3:4b' },
        },
      },
    );
    await modelCallArrives();
    await harness.stop.cancel(THREAD);
    await requestClosed();

    // An empty answer was shown to the user as a warning that the model said nothing.
    await expect(pending).resolves.toMatchObject({
      finishReason: 'cancelled',
      content: 'Stopped. No file was made.',
    });
    expect(calls).toHaveLength(1);
    expect(harness.access.settleFeature).toHaveBeenCalledTimes(1);
    // A Stop is no failed file: without the reason it would count towards the hourly failure limit.
    expect(harness.access.settleFeature).toHaveBeenCalledWith('feature-res-1', 'RELEASE', {
      reason: 'CANCELLED',
    });
    // The writer's call is the only paid one: one hold, settled once on its prompt. The file step itself holds
    // nothing (the file service meters its own work), so its settlement carries no tokens.
    expect(harness.access.reserveCredit).toHaveBeenCalledTimes(1);
    expect(harness.access.releaseCredit).not.toHaveBeenCalled();
    const metered = harness.access.finalizeCredit.mock.calls.filter(
      (args) => (args[0] as { metered: boolean }).metered,
    );
    expect(metered).toHaveLength(1);
    expect(metered[0]?.[1]).toMatchObject({ completionTokens: 0 });
    expect((metered[0]?.[1] as { promptTokens: number }).promptTokens).toBeGreaterThan(0);
  });
});
