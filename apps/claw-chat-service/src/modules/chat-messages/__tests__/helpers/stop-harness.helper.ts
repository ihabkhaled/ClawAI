import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { type Mock, vi } from 'vitest';

import { ChatExecutionManager } from '../../managers/chat-execution.manager';
import { ProviderStreamExecutor } from '../../managers/provider-stream-executor.manager';
import { StreamCancellationService } from '../../services/stream-cancellation.service';
import type { PluginToolLoopManager } from '../../managers/plugin-tool-loop.manager';
import type { ModelOutputLimitClient } from '../../clients/model-output-limit.client';
import type { ContextAssemblyManager } from '../../managers/context-assembly.manager';
import type { GeminiFilesApiManager } from '../../managers/gemini-files-api.manager';
import type { JudgeRefereeManager } from '../../managers/judge-referee.manager';
import type { QualityCheckManager } from '../../managers/quality-check.manager';
import type { SearchFirstManager } from '../../managers/search-first.manager';
import type { AccessControlService } from '../../services/access-control.service';
import type { ChatStreamService } from '../../services/chat-stream.service';
import type { AssembledContext } from '../../types/context.types';
import { createFakePaygAccessControl } from './fake-payg-access-control.helper';

/**
 * Shared test rig for "a call the user or a deadline ended must stop and be billed right" specs: the real chokepoint,
 * the real Stop registry (over an in-memory Redis), the real stream executor and the real HTTP client, against one
 * local fake provider. No other address is reachable.
 */

export const STOP_THREAD = 'thread-1';
export const STOP_PROMPT =
  'Explain how a write-ahead log makes a database crash safe, with an example.';
/** Past the reasoning splitter's 512-character hold, so streamed text reaches the lane at once. */
export const FIRST_WORDS = 'First words of the answer. '.repeat(24).trim();

/** What the fake provider does with a request to one of its model routes. */
export type ProviderBehaviour =
  /** Takes the request and never answers: not even response headers. */
  | 'silent'
  /** Streams 200 and the headers, then no byte at all (a model that is still thinking). */
  | 'headers-only'
  /** Streams its first words, then keeps generating. */
  | 'first-words'
  /** Answers whole after `GENERATES_FOR_MS`, as a buffered provider does. */
  | 'whole-answer';

export type ProviderCall = {
  path: string;
  body: string;
  closedByCaller: boolean;
  answered: boolean;
};

/** The host Ollama Cloud's connector answers with; the fake fetch maps it to the local server. */
const OLLAMA_CLOUD_HOST = 'ollama.com';

/** How long the fake model keeps generating when nobody aborts it. */
export const GENERATES_FOR_MS = 1_500;

export type FakeProvider = {
  origin: string;
  calls: ProviderCall[];
  /** The next requests to a model route (not the connector config) behave like this. */
  behave: (behaviour: ProviderBehaviour) => void;
  /** The requests whose path holds `fragment` behave like this, whatever the general behaviour is. */
  behaveOn: (fragment: string, behaviour: ProviderBehaviour) => void;
  /** One-off answers served at once, in order, to whole-answer requests; consumed first. */
  queue: (...bodies: Record<string, unknown>[]) => void;
  reset: () => void;
  close: () => Promise<void>;
};

const wholeAnswerBody = (path: string): Record<string, unknown> =>
  path.includes(':generateContent')
    ? {
        candidates: [
          { content: { parts: [{ text: 'A write-ahead log.' }] }, finishReason: 'STOP' },
        ],
        usageMetadata: { promptTokenCount: 40, candidatesTokenCount: 200 },
      }
    : {
        choices: [{ message: { content: 'A write-ahead log.' }, finish_reason: 'stop' }],
        usage: { prompt_tokens: 40, completion_tokens: 200 },
      };

/** Starts the fake provider and declares it the way a deployment declares its services. */
export async function startFakeProvider(): Promise<FakeProvider> {
  let behaviour: ProviderBehaviour = 'silent';
  const routes = new Map<string, ProviderBehaviour>();
  let queued: Record<string, unknown>[] = [];
  const state: { calls: ProviderCall[] } = { calls: [] };
  const server: Server = createServer((request: IncomingMessage, response: ServerResponse) => {
    let received = '';
    request.on('data', (chunk: Buffer) => {
      received += chunk.toString('utf8');
    });
    request.on('end', () => handle(request.url ?? '', received, response));
  });
  const handle = (path: string, received: string, response: ServerResponse): void => {
    if (path.includes('/internal/connectors/config')) {
      response.writeHead(200, { 'Content-Type': 'application/json' });
      response.end(
        JSON.stringify({ provider: 'X', baseUrl: `http://127.0.0.1:${port()}/v1`, apiKey: 'k' }),
      );
      return;
    }
    if (path.includes('/internal/connectors/models-snapshot')) {
      response.writeHead(200, { 'Content-Type': 'application/json' });
      response.end(JSON.stringify({ models: [] }));
      return;
    }
    const call: ProviderCall = { path, body: received, closedByCaller: false, answered: false };
    state.calls.push(call);
    const timers: ReturnType<typeof setTimeout>[] = [];
    response.on('close', () => {
      if (!response.writableEnded) {
        call.closedByCaller = true;
        for (const timer of timers) clearTimeout(timer);
      }
    });
    const routed = [...routes].find(([fragment]) => path.includes(fragment))?.[1];
    const mode = routed ?? behaviour;
    if (mode === 'silent') {
      return;
    }
    if (mode === 'whole-answer') {
      const next = queued.shift();
      const body = next ?? wholeAnswerBody(path);
      timers.push(
        setTimeout(
          () => {
            call.answered = true;
            response.writeHead(200, { 'Content-Type': 'application/json' });
            response.end(JSON.stringify(body));
          },
          next === undefined ? GENERATES_FOR_MS : 0,
        ),
      );
      return;
    }
    response.writeHead(200, { 'Content-Type': 'text/event-stream' });
    response.flushHeaders();
    if (mode === 'first-words') {
      response.write(
        `data: ${JSON.stringify({ choices: [{ delta: { content: FIRST_WORDS } }] })}\n\n`,
      );
    }
    timers.push(
      setTimeout(() => {
        call.answered = true;
        response.end('data: [DONE]\n\n');
      }, GENERATES_FOR_MS),
    );
  };
  const port = (): number => (server.address() as AddressInfo).port;
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${String(port())}`;
  vi.stubEnv('CONNECTOR_SERVICE_URL', origin);
  vi.stubEnv('RESEARCH_SERVICE_URL', origin);
  // A provider whose address is fixed in code (Ollama Cloud) is answered by this server; every other host is refused.
  const realFetch = globalThis.fetch;
  vi.stubGlobal('fetch', (input: URL | string, init?: RequestInit) => {
    const url = new URL(String(input));
    if (url.origin === origin) {
      return realFetch(url, init);
    }
    return url.host === OLLAMA_CLOUD_HOST
      ? realFetch(`${origin}${url.pathname}${url.search}`, init)
      : Promise.reject(new Error(`test refuses to call ${url.host}`));
  });
  return {
    origin,
    get calls() {
      return state.calls;
    },
    behave: (next) => {
      behaviour = next;
    },
    behaveOn: (fragment, next) => {
      routes.set(fragment, next);
    },
    queue: (...bodies) => {
      queued = [...bodies];
    },
    reset: () => {
      state.calls = [];
      queued = [];
      routes.clear();
      behaviour = 'silent';
    },
    close: async () => {
      vi.unstubAllGlobals();
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}

/** The real registry over an in-memory Redis: a published Stop reaches this replica's subscription. */
export async function realStopRegistry(): Promise<StreamCancellationService> {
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

export function fakeStreamService(spies: Map<PropertyKey, Mock>): ChatStreamService {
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

export type StopHarness = {
  manager: ChatExecutionManager;
  access: ReturnType<typeof createFakePaygAccessControl>;
  stop: StreamCancellationService;
  events: Map<PropertyKey, Mock>;
};

export async function buildStopHarness(
  loops: { plugin?: PluginToolLoopManager } = {},
): Promise<StopHarness> {
  const access = createFakePaygAccessControl();
  const stop = await realStopRegistry();
  const events = new Map<PropertyKey, Mock>();
  const streamService = fakeStreamService(events);
  const manager = new ChatExecutionManager(
    {
      buildPromptString: vi.fn().mockReturnValue('a prompt'),
      buildChatMessages: vi.fn().mockReturnValue([{ role: 'user', content: STOP_PROMPT }]),
      buildGeminiChatMessages: vi.fn().mockReturnValue([{ role: 'user', content: STOP_PROMPT }]),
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

export const makeStopContext = (overrides: Partial<AssembledContext> = {}): AssembledContext =>
  ({
    userId: 'user-1',
    systemPrompt: null,
    threadMessages: [
      { id: 'm1', threadId: STOP_THREAD, role: 'USER', content: STOP_PROMPT, metadata: null },
    ],
    memories: [],
    contextPackItems: [],
    fileContents: [],
    workspaceCitations: [],
    researchEvidence: [],
    researchRequested: false,
    tokenBudget: 4096,
    ...overrides,
  }) as unknown as AssembledContext;

/** The money a call that was ended early settled on: one hold, finalized once, with this usage. */
export function finalizedUsage(harness: StopHarness): {
  promptTokens: number;
  completionTokens: number;
} {
  expect(harness.access.reserveCredit).toHaveBeenCalledTimes(1);
  expect(harness.access.finalizeCredit).toHaveBeenCalledTimes(1);
  expect(harness.access.releaseCredit).not.toHaveBeenCalled();
  return harness.access.finalizeCredit.mock.calls[0]?.[1] as {
    promptTokens: number;
    completionTokens: number;
  };
}

/** A hold that was given back whole: nothing finalized, one release, with this reason. */
export function releasedReason(harness: StopHarness): unknown {
  expect(harness.access.reserveCredit).toHaveBeenCalledTimes(1);
  expect(harness.access.finalizeCredit).not.toHaveBeenCalled();
  expect(harness.access.releaseCredit).toHaveBeenCalledTimes(1);
  return harness.access.releaseCredit.mock.calls[0]?.[1];
}
