import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { type Mock, vi } from 'vitest';

import { LaneTimeoutError } from '../../../common/errors';
import { ChatExecutionManager } from '../managers/chat-execution.manager';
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

// 2026-11-29: the abort a timed-out Compare lane fires must reach the real
// transport. This drives the lane entry (`streamModelForLane`) through the
// streaming chokepoint, the stream executor and the REAL `httpStream` to a
// local HTTP server that sends one chunk and then keeps the request open, as a
// provider that is still generating does. Aborting the lane signal must close
// that request, end the lane as cancelled with the text already streamed, and
// leave the user's Stop controller for the lane untouched.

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
// Only the connector-config lookup is faked; the provider stream is the real httpStream.
vi.mock('../../../common/utilities', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  httpRequest: vi.fn(),
}));
const { httpRequest } = (await vi.importMock('../../../common/utilities')) as {
  httpRequest: Mock;
};
const { appConfigGet } = vi.hoisted(() => ({ appConfigGet: vi.fn() }));
vi.mock('../../../app/config/app.config', () => ({ AppConfig: { get: appConfigGet } }));

const PROMPT =
  'Please give a detailed, step by step comparison of three database indexing strategies, with trade-offs for write-heavy workloads.';
// Longer than the 512-character start-of-stream reasoning hold, so it reaches the lane at once.
const PARTIAL = 'partial answer '.repeat(40);

const makeContext = (): AssembledContext =>
  ({
    userId: 'user-1',
    systemPrompt: null,
    threadMessages: [{ id: 'm1', threadId: 'thread-1', role: 'USER', content: PROMPT }],
    memories: [],
    contextPackItems: [],
    fileContents: [],
    workspaceCitations: [],
    researchEvidence: [],
    researchRequested: false,
    tokenBudget: 4096,
  }) as unknown as AssembledContext;

function fakeStreamService(contentDeltas: Mock): ChatStreamService {
  const fns = new Map<PropertyKey, Mock>([['emitContentDelta', contentDeltas]]);
  return new Proxy(
    {},
    {
      get: (_target, property) => {
        if (property === 'startResponseProgressHeartbeat') {
          return () => () => {};
        }
        const existing = fns.get(property) ?? vi.fn();
        fns.set(property, existing);
        return existing;
      },
    },
  ) as unknown as ChatStreamService;
}

function build(
  access: ReturnType<typeof createFakePaygAccessControl>,
  contentDeltas: Mock,
  stopController: AbortController,
): ChatExecutionManager {
  const streamService = fakeStreamService(contentDeltas);
  return new ChatExecutionManager(
    {
      buildPromptString: vi.fn().mockReturnValue('a prompt'),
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
    streamService,
    { run: vi.fn() } as unknown as SearchFirstManager,
    access as unknown as AccessControlService,
    { uploadFile: vi.fn(), getCachedOrUpload: vi.fn() } as unknown as GeminiFilesApiManager,
    undefined,
    new ProviderStreamExecutor(streamService),
    {
      register: () => stopController,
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
  );
}

describe('a timed-out Compare lane stops its provider request (real transport)', () => {
  let server: Server;
  let baseUrl: string;
  let requestClosed: Promise<number>;

  beforeEach(async () => {
    vi.clearAllMocks();
    ProviderCircuitBreakerManager.resetAll();
    SamplingParameterSupportManager.forgetAll();
    appConfigGet.mockReturnValue({
      CONNECTOR_SERVICE_URL: 'http://connector:4011',
      OLLAMA_GENERATE_TIMEOUT_MS: 10_000,
      ENABLE_GEMINI_FILES_API: false,
      ENABLE_ANTHROPIC_NATIVE_PDF: false,
    });
    let markClosed: (at: number) => void = () => {};
    requestClosed = new Promise((resolve) => {
      markClosed = resolve;
    });
    server = createServer((request, response) => {
      request.resume();
      response.writeHead(200, { 'Content-Type': 'text/event-stream' });
      response.write(`data: ${JSON.stringify({ choices: [{ delta: { content: PARTIAL } }] })}\n\n`);
      // ...and never another byte, like a provider that is still generating.
      response.on('close', () => markClosed(Date.now()));
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    baseUrl = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}/v1`;
    httpRequest.mockImplementation(async (args: { url: string }) =>
      args.url.includes('/internal/connectors/config')
        ? { ok: true, status: 200, data: { baseUrl, apiKey: 'k' } }
        : { ok: false, status: 500, data: {} },
    );
  });

  afterEach(async () => {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it('aborting the lane signal closes the HTTP request and ends the lane as cancelled', async () => {
    const access = createFakePaygAccessControl();
    const contentDeltas = vi.fn();
    const stop = new AbortController();
    const lane = new AbortController();

    const pending = build(access, contentDeltas, stop).streamModelForLane(
      'OPENROUTER',
      'some/model',
      makeContext(),
      Date.now(),
      undefined,
      {
        threadId: 'thread-1',
        messageId: 'group-1:OPENROUTER:some/model',
        laneId: 'group-1:OPENROUTER:some/model',
        parallelGroupId: 'group-1',
        abortSignal: lane.signal,
      },
    );
    // The first chunk reached the lane: the request is open and "generating".
    await vi.waitFor(() => expect(contentDeltas).toHaveBeenCalled(), { timeout: 5_000 });

    const abortedAt = Date.now();
    lane.abort(new LaneTimeoutError(25));
    const response = await pending;
    const closedAt = await requestClosed;

    expect(closedAt - abortedAt).toBeLessThan(2_000);
    expect(response.finishReason).toBe('cancelled');
    expect(response.content).toBe(PARTIAL);
    // Settled like Stop (what streamed is billed), never left open or released whole.
    expect(access.reserveCredit).toHaveBeenCalledTimes(1);
    expect(access.finalizeCredit).toHaveBeenCalledTimes(1);
    expect(access.releaseCredit).not.toHaveBeenCalled();
    // The lane's Stop controller is not what fired: a timeout is not a user Stop.
    expect(stop.signal.aborted).toBe(false);
  });

  it('without a lane signal the stream is only stopped by Stop, as before', async () => {
    const access = createFakePaygAccessControl();
    const contentDeltas = vi.fn();
    const stop = new AbortController();

    const pending = build(access, contentDeltas, stop).streamModelForLane(
      'OPENROUTER',
      'some/model',
      makeContext(),
      Date.now(),
      undefined,
      { threadId: 'thread-1', messageId: 'msg-1' },
    );
    await vi.waitFor(() => expect(contentDeltas).toHaveBeenCalled(), { timeout: 5_000 });

    stop.abort();
    const response = await pending;
    await requestClosed;

    expect(response.finishReason).toBe('cancelled');
    expect(response.content).toBe(PARTIAL);
  });
});
