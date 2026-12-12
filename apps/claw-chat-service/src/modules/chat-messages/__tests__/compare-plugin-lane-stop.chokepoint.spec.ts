import { resetInternalHostAllowlist } from '@claw/shared-utilities';
import { type Mock, vi } from 'vitest';

import { PluginInvokeStatus } from '../enums/plugin-invoke-status.enum';
import { PluginToolLoopManager } from '../managers/plugin-tool-loop.manager';
import { ProviderCircuitBreakerManager } from '../managers/provider-circuit-breaker.manager';
import { SamplingParameterSupportManager } from '../managers/sampling-parameter-support.manager';
import type { PluginInvokePort } from '../clients/plugin-invoke.port';
import type { AssembledContext } from '../types/context.types';
import {
  buildStopHarness,
  type FakeProvider,
  makeStopContext,
  startFakeProvider,
  STOP_THREAD,
  type StopHarness,
} from './helpers/stop-harness.helper';

// 2026-12-12: a Compare lane that answers through @mentioned plugins takes the buffered path. It followed the run's
// Stop for each model request, but the plugin loop reads its own turn signal, which a lane never had: a Stop that
// arrived while one tool ran still ran every other tool of that round. Real chokepoint, real Stop registry, real HTTP.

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

const twoToolCalls = {
  model: 'glm-5.3',
  message: {
    role: 'assistant',
    content: '',
    tool_calls: [
      {
        id: 'call-1',
        function: { name: PLUGIN_TOOL.nativeName, arguments: { url: 'https://a.test' } },
      },
      {
        id: 'call-2',
        function: { name: PLUGIN_TOOL.nativeName, arguments: { url: 'https://b.test' } },
      },
    ],
  },
  done: true,
  done_reason: 'stop',
  prompt_eval_count: 40,
  eval_count: 20,
};

const finalAnswer = {
  model: 'glm-5.3',
  message: { role: 'assistant', content: 'Both pages say the same thing.' },
  done: true,
  done_reason: 'stop',
  prompt_eval_count: 90,
  eval_count: 30,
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

let provider: FakeProvider;

beforeAll(async () => {
  provider = await startFakeProvider();
  resetInternalHostAllowlist();
});

afterAll(async () => {
  vi.unstubAllEnvs();
  resetInternalHostAllowlist();
  await provider.close();
});

beforeEach(() => {
  provider.reset();
  ProviderCircuitBreakerManager.resetAll();
  SamplingParameterSupportManager.forgetAll();
  appConfigGet.mockReturnValue({
    CONNECTOR_SERVICE_URL: provider.origin,
    OLLAMA_GENERATE_TIMEOUT_MS: 10_000,
    OLLAMA_KEEP_ALIVE: '5m',
    INTER_SERVICE_AUTH_TOKEN: 't'.repeat(32),
    ENABLE_GEMINI_FILES_API: false,
    ENABLE_ANTHROPIC_NATIVE_PDF: false,
    CHAT_NATIVE_TOOL_CALLING_ENABLED: true,
    CHAT_TOOL_CATALOG_MAX_BYTES: 100_000,
  });
});

const pluginContext = (): AssembledContext =>
  makeStopContext({
    pluginRefs: [{ installId: PLUGIN_TOOL.installId, label: 'Web fetch' }],
  } as Partial<AssembledContext>);

const lane = (harness: StopHarness): ReturnType<StopHarness['manager']['streamModelForLane']> =>
  harness.manager.streamModelForLane('OLLAMA', 'glm-5.3', pluginContext(), Date.now(), undefined, {
    threadId: STOP_THREAD,
    messageId: 'group-1:OLLAMA:glm-5.3',
    laneId: 'group-1:OLLAMA:glm-5.3',
    parallelGroupId: 'group-1',
    abortSignal: new AbortController().signal,
  });

describe('Stop on a Compare lane that answers through plugins', () => {
  it('runs no further tool of the round once the Stop arrives while one is running', async () => {
    let stopped: boolean | undefined;
    const harnessRef: { current?: StopHarness } = {};
    const invoke = vi.fn(async () => {
      stopped = await harnessRef.current?.stop.cancel(STOP_THREAD);
      return { status: PluginInvokeStatus.OK, content: 'page text' };
    });
    const harness = await buildStopHarness({ plugin: pluginLoop(invoke) });
    harnessRef.current = harness;
    // The Compare run holds the thread's Stop key for the whole run.
    harness.stop.register(STOP_THREAD);
    provider.behave('whole-answer');
    provider.queue(twoToolCalls);

    const response = await lane(harness);

    expect(stopped).toBe(true);
    // The first tool ran (the Stop arrived inside it); the second was refused, and no further model was asked.
    expect(invoke).toHaveBeenCalledTimes(1);
    expect(provider.calls).toHaveLength(1);
    expect(response.finishReason).toBe('cancelled');
    // The round that was asked for is paid once; nothing is held for the round that never ran.
    expect(harness.access.reserveCredit).toHaveBeenCalledTimes(1);
    expect(harness.access.finalizeCredit).toHaveBeenCalledTimes(1);
    expect(harness.access.releaseCredit).not.toHaveBeenCalled();
  });

  it('runs every tool and asks the model again when nobody stops the lane', async () => {
    const invoke = vi.fn(async () => ({ status: PluginInvokeStatus.OK, content: 'page text' }));
    const harness = await buildStopHarness({ plugin: pluginLoop(invoke) });
    harness.stop.register(STOP_THREAD);
    provider.behave('whole-answer');
    provider.queue(twoToolCalls, finalAnswer);

    const response = await lane(harness);

    expect(invoke).toHaveBeenCalledTimes(2);
    expect(provider.calls).toHaveLength(2);
    expect(response.content).toContain('Both pages say the same thing.');
    expect(harness.access.finalizeCredit).toHaveBeenCalledTimes(2);
  });
});
