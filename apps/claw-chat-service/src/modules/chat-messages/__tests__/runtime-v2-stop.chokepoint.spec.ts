import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { EventPattern, PaygSurface, TokenLedgerContext } from '@claw/shared-types';
import { resetInternalHostAllowlist } from '@claw/shared-utilities';
import { type Mock, vi } from 'vitest';

import {
  LLAMACPP_PROVIDER,
  OLLAMA_CONNECTOR_PROVIDER,
  OLLAMA_PROVIDER,
} from '../../../common/constants';
import { EntityNotFoundException } from '../../../common/errors';
import { ChatExecutionManager } from '../managers/chat-execution.manager';
import { LongInputReaderManager } from '../managers/long-input-reader.manager';
import { ProviderCircuitBreakerManager } from '../managers/provider-circuit-breaker.manager';
import { RuntimeV2LoopManager } from '../managers/runtime-v2-loop.manager';
import { SamplingParameterSupportManager } from '../managers/sampling-parameter-support.manager';
import type { ContextAssemblyManager } from '../managers/context-assembly.manager';
import type { GeminiFilesApiManager } from '../managers/gemini-files-api.manager';
import type { JudgeRefereeManager } from '../managers/judge-referee.manager';
import type { QualityCheckManager } from '../managers/quality-check.manager';
import type { SearchFirstManager } from '../managers/search-first.manager';
import type { ModelOutputLimitClient } from '../clients/model-output-limit.client';
import type { RuntimeStartDto } from '../dto/runtime-v2.dto';
import { RuntimeV2Store } from '../repositories/runtime-v2.store';
import { RuntimeV2RedisStateMachine } from '../repositories/__tests__/runtime-v2-redis-state-machine.fake';
import type { AccessControlService } from '../services/access-control.service';
import type { ChatStreamService } from '../services/chat-stream.service';
import { RuntimeV2CommandService } from '../services/runtime-v2-command.service';
import { RuntimeV2RunStopService } from '../services/runtime-v2-run-stop.service';
import { StreamCancellationService } from '../services/stream-cancellation.service';
import type { AssembledContext } from '../types/context.types';
import { runtimeV2Sha256, stableRuntimeV2Json } from '../utilities/runtime-v2-identity.utility';
import { createFakePaygAccessControl } from './helpers/fake-payg-access-control.helper';

/**
 * Stop on a coding agent (Runtime V2) run. The Stop lands on one chat-service
 * replica while another holds the model call, as in production (4 replicas).
 * Real parts: the command service, the run journal store (over the Redis state
 * machine), the cross-replica Stop registry, the agent loop, the provider
 * chokepoint and `httpRequest` against a local HTTP provider.
 */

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
const { providerHttp, appConfigGet } = vi.hoisted(() => ({
  providerHttp: vi.fn(),
  appConfigGet: vi.fn(),
}));
// Only the connector-config lookup is faked; the provider request is the real httpRequest.
vi.mock('../../../common/utilities', async (importOriginal) => {
  const actual = await importOriginal<{ httpRequest: (args: unknown) => Promise<unknown> }>();
  return {
    ...actual,
    httpRequest: (args: { url: string }) => providerHttp(args, actual.httpRequest),
    buildInterServiceAuthHeader: () => 'Bearer test',
  };
});
vi.mock('../../../app/config/app.config', () => ({ AppConfig: { get: appConfigGet } }));

const OWNER = 'runtime_owner_000001';
const INTRUDER = 'runtime_owner_000002';
const THREAD = 'runtime_thread_00001';
const MESSAGE = 'runtime_message_0001';
const EPOCHS = { account: 1, workspace: 2, target: 3, policy: 4 };
const TOOLS = [
  {
    schemaVersion: '2.0' as const,
    name: 'workspace.read',
    version: '1.0.0',
    description: 'Read a bounded fixture.',
    operations: ['read'],
    riskClasses: ['inspect' as const],
    targetIds: ['runtime_target_00001'],
    inputSchema: { type: 'object', additionalProperties: false },
  },
];
const ANSWER =
  'The repository has three packages and each builds with the shared TypeScript config.';
const TOOL_REQUEST = JSON.stringify({
  kind: 'tool',
  toolName: 'workspace.read',
  toolVersion: '1.0.0',
  operation: 'read',
  arguments: {},
  targetId: 'runtime_target_00001',
});
const openAiReply = (content: string): string =>
  JSON.stringify({
    choices: [{ message: { content }, finish_reason: 'stop' }],
    usage: { prompt_tokens: 120, completion_tokens: 30 },
  });

const startRequest = (provider: string, model: string): RuntimeStartDto => ({
  schemaVersion: '2.0',
  threadId: THREAD,
  clientRequestId: 'runtime_request_00001',
  idempotencyKey: 'runtime_idempotency_1',
  prompt: 'Inspect the safe fixture.',
  manifestHash: `sha256:${'a'.repeat(64)}`,
  toolCatalogHash: runtimeV2Sha256(JSON.stringify(TOOLS)),
  toolDefinitions: TOOLS,
  provider,
  model,
  epochs: EPOCHS,
  budget: {
    maxModelTurns: 4,
    maxToolCalls: 4,
    maxToolRounds: 2,
    maxRepairAttempts: 1,
    maxRuntimeMs: 60_000,
    maxOutputBytes: 65_536,
    maxToolResultBytes: 32_768,
  },
});

const makeContext = (): AssembledContext =>
  ({
    userId: OWNER,
    systemPrompt: 'base',
    threadMessages: [{ id: MESSAGE, threadId: THREAD, role: 'USER', content: 'Inspect it.' }],
    memories: [],
    contextPackItems: [],
    fileContents: [],
    workspaceCitations: [],
    researchEvidence: [],
    researchRequested: false,
    tokenBudget: 4096,
  }) as unknown as AssembledContext;

/** One Redis shared by both replicas: the run markers and the Stop channel. */
function createStopBus() {
  const keys = new Set<string>();
  const listeners: ((channel: string, key: string) => void)[] = [];
  const published: string[] = [];
  const replica = async (): Promise<StreamCancellationService> => {
    const service = new StreamCancellationService(
      {
        set: vi.fn(async (key: string) => {
          keys.add(key);
          return 'OK';
        }),
        del: vi.fn(async (key: string) => (keys.delete(key) ? 1 : 0)),
        eval: vi.fn(async (_script: string, _count: number, channel: string, key: string) => {
          published.push(key);
          for (const listener of listeners) listener(channel, key);
          return 1;
        }),
      } as never,
      {
        subscribe: vi.fn(async () => {}),
        onReady: vi.fn(),
        onMessage: vi.fn((handler: (channel: string, key: string) => void) => {
          listeners.push(handler);
        }),
      } as never,
    );
    await service.onModuleInit();
    return service;
  };
  return { replica, published };
}

type ProviderRequest = { response: ServerResponse; closed: Promise<void>; url: string };

describe('Stop on a coding agent run (Runtime V2)', () => {
  let server: Server;
  let baseUrl: string;
  let requests: ProviderRequest[];
  let reply: (request: ProviderRequest, index: number) => void;

  beforeEach(async () => {
    vi.clearAllMocks();
    ProviderCircuitBreakerManager.resetAll();
    SamplingParameterSupportManager.forgetAll();
    requests = [];
    reply = () => {};
    server = createServer((request: IncomingMessage, response: ServerResponse) => {
      request.resume();
      const entry: ProviderRequest = {
        response,
        url: request.url ?? '',
        closed: new Promise((resolve) => response.on('close', () => resolve())),
      };
      requests.push(entry);
      reply(entry, requests.length - 1);
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const origin = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
    baseUrl = `${origin}/v1`;
    // httpRequest's host allowlist is read once from the process environment, where a deployed service declares
    // its local runtimes. CI sets other *_URL variables, so without these two the guard refuses this server and
    // the local Ollama and llama.cpp calls never leave (CI run 46354893990). Declared here, the guard is on
    // on every machine, not only on CI.
    vi.stubEnv('OLLAMA_SERVICE_URL', origin);
    vi.stubEnv('LLAMACPP_SERVICE_URL', origin);
    resetInternalHostAllowlist();
    appConfigGet.mockReturnValue({
      CONNECTOR_SERVICE_URL: 'http://connector:4011',
      OLLAMA_SERVICE_URL: origin,
      LLAMACPP_SERVICE_URL: origin,
      OLLAMA_GENERATE_TIMEOUT_MS: 20_000,
      OLLAMA_KEEP_ALIVE: '5m',
      ENABLE_GEMINI_FILES_API: false,
      ENABLE_ANTHROPIC_NATIVE_PDF: false,
    });
    providerHttp.mockImplementation(
      async (args: { url: string }, real: (input: unknown) => Promise<unknown>) => {
        if (args.url.includes('/internal/connectors/config')) {
          return { ok: true, status: 200, data: { baseUrl, apiKey: 'k' } };
        }
        if (!args.url.startsWith(origin)) {
          throw new Error(`this suite may only call its own server, not ${args.url}`);
        }
        return real(args);
      },
    );
  });

  afterEach(async () => {
    vi.unstubAllEnvs();
    resetInternalHostAllowlist();
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  const send = (request: ProviderRequest, body: string): void => {
    request.response.writeHead(200, { 'Content-Type': 'application/json' });
    request.response.end(body);
  };

  async function arrange(provider = 'OPENROUTER', model = 'some/model') {
    const redis = new RuntimeV2RedisStateMachine();
    const store = new RuntimeV2Store(redis);
    const request = startRequest(provider, model);
    const started = await store.start({
      ownerId: OWNER,
      messageId: MESSAGE,
      request,
      ttlSeconds: 900,
    });
    const bus = createStopBus();
    const running = await bus.replica();
    const receiving = await bus.replica();

    const access = createFakePaygAccessControl();
    const settleRoom = vi.fn();
    const accessPort = {
      ...access,
      admitAgentCall: vi.fn(async (input: { requestedMaxOutputTokens: number }) => ({
        maxOutputTokens: input.requestedMaxOutputTokens,
        settle: settleRoom,
      })),
    };
    const streamService = new Proxy(
      {},
      { get: () => vi.fn(() => () => {}) },
    ) as unknown as ChatStreamService;
    const execution = new ChatExecutionManager(
      {
        buildPromptString: vi.fn().mockReturnValue('a prompt of a few words'.repeat(20)),
        buildChatMessages: vi.fn().mockReturnValue([{ role: 'user', content: 'hi' }]),
      } as unknown as ContextAssemblyManager,
      {} as unknown as QualityCheckManager,
      { setExecutionManager: vi.fn() } as unknown as JudgeRefereeManager,
      streamService,
      {} as unknown as SearchFirstManager,
      accessPort as unknown as AccessControlService,
      {} as unknown as GeminiFilesApiManager,
      undefined,
      undefined,
      running,
      undefined,
      undefined,
      undefined,
      {
        find: vi.fn().mockResolvedValue(undefined),
        record: vi.fn().mockResolvedValue(undefined),
      } as unknown as ModelOutputLimitClient,
    );

    // The real resolver sends a loopback URL to ollama.com; this suite may reach only its own server.
    (
      execution as unknown as { resolveOllamaConnectorBaseUrl: (stored: string) => string }
    ).resolveOllamaConnectorBaseUrl = (stored) => stored;

    const messages = {
      create: vi.fn().mockResolvedValue({}),
      findRecentByThreadId: vi.fn().mockResolvedValue([]),
      findById: vi.fn().mockResolvedValue(null),
    };
    const threads = { findById: vi.fn().mockResolvedValue({ id: THREAD, userId: OWNER }) };
    const gateway = { build: vi.fn(async () => ({ context: makeContext() })) };
    const rabbit = { publish: vi.fn().mockResolvedValue(undefined) };
    const loop = new RuntimeV2LoopManager(
      messages as never,
      threads as never,
      store,
      gateway as never,
      execution,
      { assertRoutedAgentModel: vi.fn() } as never,
      rabbit as never,
      new RuntimeV2RunStopService(running, store),
    );
    // The replica the Stop lands on: same journal, its own registry, no run of its own.
    const commandsOn = (replica: StreamCancellationService): RuntimeV2CommandService =>
      new RuntimeV2CommandService(
        threads as never,
        store,
        loop,
        { effectiveBinding: vi.fn(async (bound: unknown) => bound) } as never,
        {} as never,
        undefined,
        new RuntimeV2RunStopService(replica, store),
      );
    const stopCommand = (key = 'runtime_cancel_key_01') => ({
      generation: started.generation,
      idempotencyKey: key,
      epochs: EPOCHS,
      requestedAt: '2026-11-30T10:00:00.000Z',
    });
    const stop = (userId = OWNER, key?: string) =>
      commandsOn(receiving).cancel(userId, THREAD, started.runId, stopCommand(key));
    const route = (): Promise<boolean> =>
      loop.tryHandleRouted({
        messageId: MESSAGE,
        threadId: THREAD,
        selectedProvider: provider,
        selectedModel: model,
        routingMode: 'MANUAL_MODEL',
      } as never);
    const journal = async (): Promise<string[]> => {
      const binding = await store.resolveBinding({
        ownerId: OWNER,
        threadId: THREAD,
        runId: started.runId,
        generation: started.generation,
        ttlSeconds: 900,
      });
      const read = await store.readEvents({ ...binding, after: -1 });
      return read.events.map((event) => event.type);
    };
    return {
      access,
      accessPort,
      commands: commandsOn(receiving),
      execution,
      gateway,
      journal,
      messages,
      published: bus.published,
      rabbit,
      route,
      settleRoom,
      started,
      stop,
      store,
    };
  }

  type Arranged = Awaited<ReturnType<typeof arrange>>;
  const providerCalled = (count = 1): Promise<void> =>
    vi.waitFor(() => expect(requests).toHaveLength(count), { timeout: 5_000 });

  function expectBilledAsStopped(run: Arranged): void {
    expect(run.access.reserveCredit).toHaveBeenCalledTimes(1);
    expect(run.access.finalizeCredit).toHaveBeenCalledTimes(1);
    expect(run.access.releaseCredit).not.toHaveBeenCalled();
    const usage = (run.access.finalizeCredit as Mock).mock.calls[0]?.[1] as {
      promptTokens: number;
      completionTokens: number;
    };
    // The web Stop's rule: the prompt estimate plus what reached us, never zero.
    expect(usage.promptTokens).toBeGreaterThan(0);
    expect(usage.completionTokens).toBe(0);
    expect(run.access.recordUsage).toHaveBeenCalledTimes(1);
    expect(run.access.recordUsage).toHaveBeenCalledWith(
      expect.objectContaining({ inputTokens: usage.promptTokens, outputTokens: 0 }),
    );
    // The quota room claimed for the call is given back exactly through the settlement.
    expect(run.settleRoom.mock.calls[0]?.[0]).toBe(usage.promptTokens);
  }

  async function expectCancelledJournal(run: Arranged): Promise<void> {
    const events = await run.journal();
    expect(events.filter((type) => type === 'run.cancelled')).toHaveLength(1);
    expect(events).not.toContain('run.failed');
    expect(events).not.toContain('run.paused');
    expect(events).not.toContain('run.completed');
  }

  it.each([
    ['a cloud provider', 'OPENROUTER', 'some/model'],
    ['Ollama Cloud', OLLAMA_CONNECTOR_PROVIDER, 'gpt-oss:120b'],
    ['local Ollama', OLLAMA_PROVIDER, 'qwen3:1.7b'],
    ['llama.cpp', LLAMACPP_PROVIDER, 'some-gguf'],
  ])(
    'before any byte of the answer: aborts the call on the replica that holds it (%s)',
    async (_label, provider, model) => {
      const run = await arrange(provider, model);
      const handled = run.route();
      await providerCalled();

      await run.stop();

      await requests[0]?.closed;
      await expect(handled).resolves.toBe(true);
      expect(requests).toHaveLength(1);
      expectBilledAsStopped(run);
      await expectCancelledJournal(run);
      expect(run.messages.create).not.toHaveBeenCalled();
    },
  );

  it('with the response half sent: closes it and bills the same way', async () => {
    const run = await arrange();
    reply = (request) => {
      request.response.writeHead(200, { 'Content-Type': 'application/json' });
      request.response.write('{"choices":[{"message":{"content":"half an ans');
    };
    const handled = run.route();
    await providerCalled();
    // Let the headers and the first bytes arrive before the Stop.
    await new Promise((resolve) => setTimeout(resolve, 100));

    await run.stop();

    await requests[0]?.closed;
    await expect(handled).resolves.toBe(true);
    expectBilledAsStopped(run);
    await expectCancelledJournal(run);
  });

  it('still tells audit and tracing about the stopped call, with no text', async () => {
    const run = await arrange();
    const handled = run.route();
    await providerCalled();
    await run.stop();
    await handled;

    expect(run.rabbit.publish).toHaveBeenCalledTimes(1);
    const [pattern, event] = run.rabbit.publish.mock.calls[0] as [string, Record<string, unknown>];
    expect(pattern).toBe(EventPattern.MESSAGE_COMPLETED);
    expect(event).not.toHaveProperty('content');
  });

  it('a nearly empty token window refuses every part of an outside file reading', async () => {
    const run = await arrange();
    run.accessPort.admitAgentCall.mockRejectedValue(new Error('token window reached'));
    const reader = new LongInputReaderManager(
      run.execution,
      { append: vi.fn() } as never,
      {} as never,
      {} as never,
    );
    const context = {
      ...makeContext(),
      userId: OWNER,
      fileContents: [{ id: 'f1', filename: 'big.txt', extractedText: 'cut' }],
      oversizedFiles: [{ fileId: 'f1', filename: 'big.txt', text: 'word '.repeat(2_000) }],
    } as unknown as AssembledContext;
    const onReply = vi.fn();

    const read = await reader.readFor({
      context,
      request: 'sum it',
      allowEachPart: false,
      target: {
        provider: 'OPENROUTER',
        model: 'some/model',
        threadId: THREAD,
        requestKey: MESSAGE,
        threadSettings: undefined,
        ledgerContext: TokenLedgerContext.CHAT,
        surface: PaygSurface.CODING_AGENT,
        onReply,
      },
    });

    expect(run.accessPort.admitAgentCall).toHaveBeenCalled();
    expect(run.access.reserveCredit).not.toHaveBeenCalled();
    expect(requests).toHaveLength(0);
    expect(onReply).not.toHaveBeenCalled();
    expect(read.context.fileContents[0]?.extractedText).toContain('could not be read');
  });

  it('while the hold is being taken: gives it back and never calls the provider', async () => {
    const run = await arrange();
    let openHold: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      openHold = resolve;
    });
    run.access.reserveCredit.mockImplementation(async () => {
      await gate;
      return run.access.hold;
    });
    const handled = run.route();
    await vi.waitFor(() => expect(run.access.reserveCredit).toHaveBeenCalled());

    await run.stop();
    openHold();

    await expect(handled).resolves.toBe(true);
    expect(requests).toHaveLength(0);
    expect(run.access.releaseCredit).toHaveBeenCalledTimes(1);
    expect(run.access.releaseCredit).toHaveBeenCalledWith(run.access.hold, 'CANCELLED');
    expect(run.access.finalizeCredit).not.toHaveBeenCalled();
    expect(run.access.recordUsage).not.toHaveBeenCalled();
    await expectCancelledJournal(run);
  });

  it('before the call is reached (context still being built): no hold, no call', async () => {
    const run = await arrange();
    let openContext: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      openContext = resolve;
    });
    run.gateway.build.mockImplementation(async () => {
      await gate;
      return { context: makeContext() };
    });
    const handled = run.route();
    await vi.waitFor(() => expect(run.gateway.build).toHaveBeenCalled());

    await run.stop();
    openContext();

    await expect(handled).resolves.toBe(true);
    expect(requests).toHaveLength(0);
    expect(run.access.reserveCredit).not.toHaveBeenCalled();
    expect(run.access.recordUsage).not.toHaveBeenCalled();
    await expectCancelledJournal(run);
  });

  it('after the run completed: refused, broadcasts nothing and changes no bill', async () => {
    const run = await arrange();
    reply = (request) => send(request, openAiReply(ANSWER));
    await run.route();

    await expect(run.stop()).rejects.toThrow();

    expect(run.published).toHaveLength(0);
    expect(run.access.finalizeCredit).toHaveBeenCalledTimes(1);
    expect(run.access.releaseCredit).not.toHaveBeenCalled();
    expect(run.access.recordUsage).toHaveBeenCalledWith(
      expect.objectContaining({ inputTokens: 120, outputTokens: 30 }),
    );
    await expect(run.journal()).resolves.toContain('run.completed');
  });

  it('pressed twice (and again under a new key): one abort, one settlement', async () => {
    const run = await arrange();
    const handled = run.route();
    await providerCalled();

    const [first, replay] = await Promise.all([run.stop(), run.stop()]);
    await handled;

    expect(first.runId).toBe(replay.runId);
    await expect(run.stop(OWNER, 'runtime_cancel_key_02')).rejects.toThrow();
    expectBilledAsStopped(run);
    await expectCancelledJournal(run);
  });

  it('by a user who does not own the run: refused, and the call keeps running', async () => {
    const run = await arrange();
    reply = () => {};
    const handled = run.route();
    await providerCalled();
    let closed = false;
    void requests[0]?.closed.then(() => {
      closed = true;
    });

    await expect(run.stop(INTRUDER)).rejects.toBeInstanceOf(EntityNotFoundException);
    await new Promise((resolve) => setTimeout(resolve, 100));

    expect(closed).toBe(false);
    expect(run.published).toHaveLength(0);
    expect(run.access.finalizeCredit).not.toHaveBeenCalled();
    send(requests[0] as ProviderRequest, openAiReply(ANSWER));
    await handled;
    await expect(run.journal()).resolves.toContain('run.completed');
  });

  // Found live 2026-11-30: the loop went on to store the reply, then the journal refused it.
  it('while the finished answer is being settled: billed on actual usage, no reply saved, nothing fails', async () => {
    const run = await arrange();
    reply = (request) => send(request, openAiReply(ANSWER));
    let openSettle: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      openSettle = resolve;
    });
    run.access.finalizeCredit.mockImplementation(async () => {
      await gate;
    });
    const handled = run.route();
    await vi.waitFor(() => expect(run.access.finalizeCredit).toHaveBeenCalled());

    await run.stop();
    openSettle();

    await expect(handled).resolves.toBe(true);
    expect(run.access.finalizeCredit).toHaveBeenCalledTimes(1);
    expect(run.access.releaseCredit).not.toHaveBeenCalled();
    expect(run.access.recordUsage).toHaveBeenCalledTimes(1);
    expect(run.access.recordUsage).toHaveBeenCalledWith(
      expect.objectContaining({ inputTokens: 120, outputTokens: 30 }),
    );
    expect(run.messages.create).not.toHaveBeenCalled();
    await expectCancelledJournal(run);
  });

  it('after the call and before the reply is stored: no reply saved, nothing fails', async () => {
    const run = await arrange();
    reply = (request) => send(request, openAiReply(ANSWER));
    // Past the model call and its Stop key: the Stop lands as the answer is being written.
    let stopped = false;
    const append = run.store.appendModelOutput.bind(run.store);
    vi.spyOn(run.store, 'appendModelOutput').mockImplementation(async (input) => {
      if (!stopped) {
        stopped = true;
        await run.stop();
      }
      return append(input);
    });

    await expect(run.route()).resolves.toBe(true);

    expect(run.messages.create).not.toHaveBeenCalled();
    await expectCancelledJournal(run);
  });

  it('before routing delivers the run: nothing is held, called or logged as a failure', async () => {
    const run = await arrange();
    reply = (request) => send(request, openAiReply(ANSWER));
    await run.stop();

    await expect(run.route()).resolves.toBe(true);

    expect(requests).toHaveLength(0);
    expect(run.access.reserveCredit).not.toHaveBeenCalled();
    expect(run.access.recordUsage).not.toHaveBeenCalled();
    expect(run.messages.create).not.toHaveBeenCalled();
    await expectCancelledJournal(run);
  });

  it('during a repair turn: that call is aborted and no further one is made', async () => {
    const run = await arrange();
    // The first reply asks for a tool the run was never given, so a repair turn follows and hangs.
    reply = (request, index) => {
      if (index === 0) {
        send(request, openAiReply(TOOL_REQUEST.replace('workspace.read', 'workspace.shell')));
      }
    };
    const handled = run.route();
    await providerCalled(2);

    await run.stop();

    await requests[1]?.closed;
    await expect(handled).resolves.toBe(true);
    expect(requests).toHaveLength(2);
    expect(run.access.reserveCredit).toHaveBeenCalledTimes(2);
    expect(run.access.finalizeCredit).toHaveBeenCalledTimes(2);
    expect(run.access.releaseCredit).not.toHaveBeenCalled();
    await expectCancelledJournal(run);
  });

  it('during an intent correction: the correction is not retried', async () => {
    const run = await arrange();
    reply = (request, index) => {
      if (index === 0) send(request, openAiReply("I'll start by listing the workspace."));
    };
    const handled = run.route();
    await providerCalled(2);

    await run.stop();

    await expect(handled).resolves.toBe(true);
    expect(requests).toHaveLength(2);
    await expectCancelledJournal(run);
  });

  it('during a continuation: the result is still acknowledged and nothing fails', async () => {
    const run = await arrange();
    reply = (request, index) => {
      if (index === 0) send(request, openAiReply(TOOL_REQUEST));
    };
    await run.route();
    const requested = run.messages.create.mock.calls[0]?.[0] as {
      metadata: { runtimeV2: { invocationId: string } };
    };
    const invocationId = requested.metadata.runtimeV2.invocationId;
    const structured = { ok: true };
    const canonical = stableRuntimeV2Json({ error: null, modelText: null, structured });
    const submitted = run.commands.submitResult(OWNER, THREAD, run.started.runId, {
      generation: run.started.generation,
      idempotencyKey: 'runtime_result_key_001',
      epochs: EPOCHS,
      result: {
        schemaVersion: '2.0',
        invocationId,
        status: 'succeeded',
        structured,
        receipt: {
          schemaVersion: '2.0',
          receiptId: 'runtime_receipt_000001',
          invocationId,
          argumentHash: runtimeV2Sha256(stableRuntimeV2Json({})),
          resultHash: runtimeV2Sha256(canonical),
          startedAt: '2026-11-30T10:00:00.000Z',
          completedAt: '2026-11-30T10:00:01.000Z',
          durationMs: 1_000,
          outputBytes: new TextEncoder().encode(canonical).byteLength,
          truncated: false,
          redactionApplied: false,
        },
        continuation: { action: 'continue', nextTurnId: 'runtime_turn_000000002' },
      },
    });
    await providerCalled(2);

    await run.stop();

    await requests[1]?.closed;
    await expect(submitted).resolves.toMatchObject({ runId: run.started.runId });
    expect(run.access.finalizeCredit).toHaveBeenCalledTimes(2);
    expect(run.access.releaseCredit).not.toHaveBeenCalled();
    await expectCancelledJournal(run);
  });
});
