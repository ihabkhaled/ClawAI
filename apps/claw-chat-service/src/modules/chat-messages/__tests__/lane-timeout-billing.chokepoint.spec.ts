import { type Mock, vi } from 'vitest';

import { ChatSurface } from '../../../common/enums/chat-surface.enum';
import { LaneTimeoutError } from '../../../common/errors';
import { MEDIA_TOOL_NAME } from '../constants/media-tools.constants';
import { PluginInvokeStatus } from '../enums/plugin-invoke-status.enum';
import { MediaKind } from '../enums/media-kind.enum';
import { ChatExecutionManager } from '../managers/chat-execution.manager';
import { ConsensusExecutionManager } from '../managers/consensus-execution.manager';
import { MediaToolLoopManager } from '../managers/media-tool-loop.manager';
import { PluginToolLoopManager } from '../managers/plugin-tool-loop.manager';
import { ProviderCircuitBreakerManager } from '../managers/provider-circuit-breaker.manager';
import { SamplingParameterSupportManager } from '../managers/sampling-parameter-support.manager';
import type { PluginInvokePort } from '../clients/plugin-invoke.port';
import type { ContextAssemblyManager } from '../managers/context-assembly.manager';
import type { GeminiFilesApiManager } from '../managers/gemini-files-api.manager';
import type { JudgeRefereeManager } from '../managers/judge-referee.manager';
import type { ProviderStreamExecutor } from '../managers/provider-stream-executor.manager';
import type { QualityCheckManager } from '../managers/quality-check.manager';
import type * as ModelCapabilityModule from '../clients/model-capability.client';
import type { SearchFirstManager } from '../managers/search-first.manager';
import type { ModelOutputLimitClient } from '../clients/model-output-limit.client';
import type { AccessControlService } from '../services/access-control.service';
import type { ChatStreamService } from '../services/chat-stream.service';
import type { StreamCancellationService } from '../services/stream-cancellation.service';
import type { AssembledContext } from '../types/context.types';
import type { LlmResponse } from '../types/execution.types';
import type { ParallelModelResponse, ParallelModelTarget } from '../types/parallel.types';
import { createFakePaygAccessControl } from './helpers/fake-payg-access-control.helper';

// 2026-11-29 billing gap: a Consensus candidate that ran out of time kept its
// provider request open and was billed in full; so did a Compare lane that used
// @mentioned plugins or media tools, because those take the buffered path and
// the lane's abort signal never reached it.

const LANE_TIMEOUT_MS = 60;
/** How long the fake provider "keeps generating" when nobody aborts it. */
const PROVIDER_FINISHES_MS = 600;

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
// The real client would dial the catalog and use up this spec's short lane timeout.
vi.mock('../clients/model-capability.client', async (importOriginal) => {
  const actual = await importOriginal<typeof ModelCapabilityModule>();
  vi.spyOn(actual.ModelCapabilityClient.prototype, 'resolveEffortValues').mockResolvedValue([]);
  return actual;
});
const gateway = vi.hoisted(() => ({
  startMedia: vi.fn(),
  awaitMedia: vi.fn(),
  cancelMedia: vi.fn(),
  linkMedia: vi.fn(),
}));
vi.mock('../utilities/media-gateway.utility', () => gateway);
vi.mock('../../../common/utilities', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  httpRequest: vi.fn(),
  httpStream: vi.fn(),
}));
const { httpRequest } = (await vi.importMock('../../../common/utilities')) as {
  httpRequest: Mock;
};
const { appConfigGet } = vi.hoisted(() => ({ appConfigGet: vi.fn() }));
vi.mock('../../../app/config/app.config', () => ({ AppConfig: { get: appConfigGet } }));

type ProviderCall = { signal: AbortSignal | undefined; finished: boolean };

const textReply = (content: string): unknown => ({
  choices: [{ message: { content }, finish_reason: 'stop' }],
  usage: { prompt_tokens: 100, completion_tokens: 20 },
});

const toolReply = (name: string, args: Record<string, unknown>): unknown => ({
  choices: [
    {
      message: {
        content: '',
        tool_calls: [
          { id: 'call-1', type: 'function', function: { name, arguments: JSON.stringify(args) } },
        ],
      },
      finish_reason: 'tool_calls',
    },
  ],
  usage: { prompt_tokens: 100, completion_tokens: 20 },
});

/** The provider hop: answers from `replies`; when none is left it hangs until aborted or "done". */
function fakeProvider(replies: unknown[]): ProviderCall[] {
  const calls: ProviderCall[] = [];
  httpRequest.mockImplementation(async (options: { url: string; signal?: AbortSignal }) => {
    if (options.url.includes('/internal/connectors/config')) {
      return { ok: true, status: 200, data: { baseUrl: 'https://api.x.ai/v1', apiKey: 'k' } };
    }
    const record: ProviderCall = { signal: options.signal, finished: false };
    calls.push(record);
    const next = replies.shift();
    if (next !== undefined) {
      record.finished = true;
      return { ok: true, status: 200, data: next };
    }
    return new Promise((resolve, reject) => {
      const done = setTimeout(() => {
        record.finished = true;
        resolve({ ok: true, status: 200, data: textReply('generated to the end') });
      }, PROVIDER_FINISHES_MS);
      const abort = (): void => {
        clearTimeout(done);
        reject(new DOMException('This operation was aborted', 'AbortError'));
      };
      if (options.signal?.aborted === true) {
        abort();
      }
      options.signal?.addEventListener('abort', abort, { once: true });
    });
  });
  return calls;
}

const makeContext = (text: string, overrides: Partial<AssembledContext> = {}): AssembledContext =>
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
    ...overrides,
  }) as unknown as AssembledContext;

function silentStream(): ChatStreamService {
  return new Proxy({}, { get: () => vi.fn() }) as unknown as ChatStreamService;
}

function buildExecution(
  access: ReturnType<typeof createFakePaygAccessControl>,
  loops: { plugin?: PluginToolLoopManager; media?: MediaToolLoopManager } = {},
): ChatExecutionManager {
  return new ChatExecutionManager(
    {
      buildPromptString: vi.fn().mockReturnValue('a prompt'),
      buildChatMessages: vi.fn().mockReturnValue([{ role: 'user', content: 'hi' }]),
      buildGeminiChatMessages: vi.fn().mockReturnValue([{ role: 'user', content: 'hi' }]),
    } as unknown as ContextAssemblyManager,
    {} as unknown as QualityCheckManager,
    { setExecutionManager: vi.fn() } as unknown as JudgeRefereeManager,
    silentStream(),
    {} as unknown as SearchFirstManager,
    access as unknown as AccessControlService,
    {} as unknown as GeminiFilesApiManager,
    undefined,
    {} as unknown as ProviderStreamExecutor,
    {
      register: () => new AbortController(),
      getController: vi.fn(),
      release: vi.fn(),
    } as unknown as StreamCancellationService,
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
    loops.media,
  );
}

const settle = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

const pluginTool = {
  nativeName: 'plugin_web-fetch_fetch_page',
  installId: '11111111-1111-4111-8111-111111111111',
  pluginSlug: 'web-fetch',
  toolName: 'fetch_page',
  title: 'Fetch a page',
  description: 'Reads one public web page.',
  inputSchema: { type: 'object', properties: { url: { type: 'string' } } },
  riskLevel: 'READ',
};

function pluginPort(invoke: Mock): PluginInvokePort {
  return {
    resolve: vi.fn().mockResolvedValue({
      tools: [pluginTool],
      systemBlock: 'Use the plugin.',
      limits: { maxRounds: 3, maxCallsPerTurn: 6, timeoutMs: 30_000 },
      notices: [],
    }),
    invoke,
  } as unknown as PluginInvokePort;
}

const okInvoke = (): Mock =>
  vi.fn().mockResolvedValue({
    status: PluginInvokeStatus.OK,
    content: 'page text',
    truncated: false,
    durationMs: 1,
  });

const pluginContext = (): AssembledContext =>
  makeContext('Read https://example.com for me', {
    platformSurface: ChatSurface.COMPARE,
    pluginRefs: [{ installId: pluginTool.installId, label: 'Web fetch' }],
  });

const laneStream = (signal: AbortSignal) => ({
  threadId: 'th-1',
  messageId: 'group-1:GROK:grok-4',
  laneId: 'group-1:GROK:grok-4',
  parallelGroupId: 'group-1',
  abortSignal: signal,
});

describe('a timed-out lane stops paying (chokepoint to provider hop)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    ProviderCircuitBreakerManager.resetAll();
    SamplingParameterSupportManager.forgetAll();
    appConfigGet.mockReturnValue({
      CONNECTOR_SERVICE_URL: 'http://connector:4011',
      OLLAMA_GENERATE_TIMEOUT_MS: LANE_TIMEOUT_MS,
      ENABLE_GEMINI_FILES_API: false,
      ENABLE_ANTHROPIC_NATIVE_PDF: false,
      CHAT_NATIVE_TOOL_CALLING_ENABLED: true,
      CHAT_TOOL_CATALOG_MAX_BYTES: 100_000,
    });
    gateway.startMedia.mockResolvedValue({
      ok: true,
      id: 'gen-1',
      provider: 'IMAGE_GEMINI',
      model: 'image-model',
    });
    gateway.cancelMedia.mockResolvedValue(true);
  });

  it('a timed-out Consensus candidate aborts its provider request and is not billed', async () => {
    const calls = fakeProvider([]);
    const access = createFakePaygAccessControl();
    const consensus = new ConsensusExecutionManager(
      buildExecution(access),
      {} as never,
      {} as never,
      silentStream(),
      {} as never,
      access as unknown as AccessControlService,
    );
    const run = consensus as unknown as {
      executeWithTimeout: (
        threadId: string,
        target: ParallelModelTarget,
        index: number,
        total: number,
        context: AssembledContext,
        settings: undefined,
      ) => Promise<ParallelModelResponse>;
    };

    const result = await run.executeWithTimeout(
      'th-1',
      { provider: 'GROK', model: 'grok-4' },
      1,
      2,
      makeContext('What is two plus two?'),
      undefined,
    );
    await settle(PROVIDER_FINISHES_MS + 100);

    expect(result.status).toBe('timeout');
    expect(calls).toHaveLength(1);
    expect(calls[0]?.signal?.aborted).toBe(true);
    expect(calls[0]?.finished).toBe(false);
    expect(access.finalizeCredit).not.toHaveBeenCalled();
    expect(access.recordUsage).not.toHaveBeenCalled();
    expect(access.releaseCredit).toHaveBeenCalledTimes(1);
    expect(access.releaseCredit).toHaveBeenCalledWith(access.hold, 'TIMEOUT');
  });

  it('a plugin Compare lane aborts the running model round', async () => {
    const calls = fakeProvider([]);
    const access = createFakePaygAccessControl();
    const manager = buildExecution(access, {
      plugin: new PluginToolLoopManager(pluginPort(okInvoke())),
    });
    const lane = new AbortController();

    const pending = manager.streamModelForLane(
      'GROK',
      'grok-4',
      pluginContext(),
      Date.now(),
      undefined,
      laneStream(lane.signal),
      { hold: access.hold },
    );
    const outcome = expect(pending).rejects.toBeDefined();
    await vi.waitFor(() => expect(calls).toHaveLength(1));
    lane.abort(new LaneTimeoutError(LANE_TIMEOUT_MS));
    await outcome;

    expect(calls[0]?.signal?.aborted).toBe(true);
    expect(access.finalizeCredit).not.toHaveBeenCalled();
    expect(access.releaseCredit).toHaveBeenCalledTimes(1);
    expect(access.releaseCredit).toHaveBeenCalledWith(access.hold, 'TIMEOUT');
  });

  it('a plugin lane that times out during a tool call bills the finished round and stops', async () => {
    const calls = fakeProvider([
      toolReply(pluginTool.nativeName, { url: 'https://example.com' }),
      textReply('never asked for'),
    ]);
    const access = createFakePaygAccessControl();
    const lane = new AbortController();
    const invoke = vi.fn().mockImplementation(async () => {
      lane.abort(new LaneTimeoutError(LANE_TIMEOUT_MS));
      return { status: PluginInvokeStatus.OK, content: 'page', truncated: false, durationMs: 1 };
    });
    const manager = buildExecution(access, {
      plugin: new PluginToolLoopManager(pluginPort(invoke)),
    });

    await expect(
      manager.streamModelForLane(
        'GROK',
        'grok-4',
        pluginContext(),
        Date.now(),
        undefined,
        laneStream(lane.signal),
        { hold: access.hold },
      ),
    ).rejects.toBeInstanceOf(LaneTimeoutError);

    expect(calls).toHaveLength(1);
    // Round one really ran: it is settled and counted. No second round, no second hold.
    expect(access.finalizeCredit).toHaveBeenCalledTimes(1);
    expect(access.recordUsage).toHaveBeenCalledTimes(1);
    expect(access.reserveCredit).not.toHaveBeenCalled();
    expect(access.releaseCredit).not.toHaveBeenCalled();
  });

  it('a media-tool lane that times out cancels the generation and asks no further model', async () => {
    const calls = fakeProvider([
      toolReply(MEDIA_TOOL_NAME.get(MediaKind.IMAGE) ?? '', { prompt: 'a red fox' }),
      textReply('never asked for'),
    ]);
    const access = createFakePaygAccessControl();
    const lane = new AbortController();
    gateway.awaitMedia.mockImplementation(
      async (_kind: MediaKind, _id: string, options: { signal?: AbortSignal }) => {
        lane.abort(new LaneTimeoutError(LANE_TIMEOUT_MS));
        return options.signal?.aborted === true
          ? { state: 'cancelled', snapshot: undefined }
          : { state: 'completed', snapshot: { id: 'gen-1', status: 'COMPLETED' } };
      },
    );
    const media = new MediaToolLoopManager(access as unknown as AccessControlService);
    const manager = buildExecution(access, { media });

    await manager
      .streamModelForLane(
        'GROK',
        'grok-4',
        makeContext('draw me a red fox', { platformSurface: ChatSurface.COMPARE }),
        Date.now(),
        undefined,
        laneStream(lane.signal),
        { hold: access.hold },
      )
      .catch(() => null);

    expect(gateway.cancelMedia).toHaveBeenCalledWith(MediaKind.IMAGE, 'gen-1', 'user-1');
    expect(calls).toHaveLength(1);
    expect(access.finalizeCredit).toHaveBeenCalledTimes(1);
    expect(access.reserveCredit).not.toHaveBeenCalled();
  });

  it('one media lane timing out does not stop media on the other lanes of the same message', async () => {
    const access = createFakePaygAccessControl();
    const media = new MediaToolLoopManager(access as unknown as AccessControlService);
    const lane = new AbortController();
    const context = makeContext('draw me a red fox', { platformSurface: ChatSurface.COMPARE });
    gateway.awaitMedia.mockImplementationOnce(async () => {
      lane.abort(new LaneTimeoutError(LANE_TIMEOUT_MS));
      return { state: 'cancelled', snapshot: undefined };
    });
    fakeProvider([toolReply(MEDIA_TOOL_NAME.get(MediaKind.IMAGE) ?? '', { prompt: 'fox' })]);
    await buildExecution(access, { media })
      .streamModelForLane('GROK', 'grok-4', context, Date.now(), undefined, laneStream(lane.signal))
      .catch(() => null);
    gateway.awaitMedia.mockResolvedValue({
      state: 'completed',
      snapshot: { id: 'gen-1', status: 'COMPLETED' },
    });
    fakeProvider([
      toolReply(MEDIA_TOOL_NAME.get(MediaKind.IMAGE) ?? '', { prompt: 'fox' }),
      textReply('here it is'),
    ]);

    const other: LlmResponse = await buildExecution(access, { media }).streamModelForLane(
      'GROK',
      'grok-4',
      context,
      Date.now(),
      undefined,
      laneStream(new AbortController().signal),
    );

    expect(other.content).toBe('here it is');
    expect(gateway.startMedia).toHaveBeenCalledTimes(2);
  });

  it('a lane already timed out before its call takes no hold and gives a caller hold back', async () => {
    const calls = fakeProvider([textReply('never asked for')]);
    const access = createFakePaygAccessControl();
    const lane = new AbortController();
    lane.abort(new LaneTimeoutError(LANE_TIMEOUT_MS));

    await expect(
      buildExecution(access, {
        plugin: new PluginToolLoopManager(pluginPort(okInvoke())),
      }).streamModelForLane(
        'GROK',
        'grok-4',
        pluginContext(),
        Date.now(),
        undefined,
        laneStream(lane.signal),
        { hold: access.hold },
      ),
    ).rejects.toBeInstanceOf(LaneTimeoutError);

    expect(calls).toHaveLength(0);
    expect(access.reserveCredit).not.toHaveBeenCalled();
    expect(access.releaseCredit).toHaveBeenCalledTimes(1);
  });
});
