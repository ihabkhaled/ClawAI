import { resetInternalHostAllowlist } from '@claw/shared-utilities';
import { type Mock, vi } from 'vitest';

import { PluginConsentState } from '../enums/plugin-consent-state.enum';
import { PluginInvokeStatus } from '../enums/plugin-invoke-status.enum';
import { PluginToolLoopManager } from '../managers/plugin-tool-loop.manager';
import { ProviderCircuitBreakerManager } from '../managers/provider-circuit-breaker.manager';
import { SamplingParameterSupportManager } from '../managers/sampling-parameter-support.manager';
import type { PluginConsentPort } from '../clients/plugin-consent.port';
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

// L1: Stop must work while an approval card is waiting in EVERY lab, not only in normal chat and Compare. A lab (Consensus,
// Escalation, Pipeline, ...) calls the chokepoint with no per-call Stop of its own, only the thread's Stop key its run
// holds; the plugin loop read no signal, so it kept waiting and a late yes ran the change after Stop. Real chokepoint,
// real Stop registry, real HTTP; the lab is the context with no `userStopSignal`.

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
  nativeName: 'plugin_shop_create_order',
  installId: '11111111-1111-4111-8111-111111111111',
  pluginSlug: 'shop',
  toolName: 'create_order',
  title: 'Create an order',
  description: 'Creates one order.',
  inputSchema: { type: 'object', properties: { item: { type: 'string' } } },
  riskLevel: 'WRITE',
};

const toolCall = {
  model: 'glm-5.3',
  message: {
    role: 'assistant',
    content: '',
    tool_calls: [
      { id: 'call-1', function: { name: PLUGIN_TOOL.nativeName, arguments: { item: 'x' } } },
    ],
  },
  done: true,
  done_reason: 'stop',
  prompt_eval_count: 40,
  eval_count: 20,
};

const finalAnswer = {
  model: 'glm-5.3',
  message: { role: 'assistant', content: 'Done.' },
  done: true,
  done_reason: 'stop',
  prompt_eval_count: 90,
  eval_count: 30,
};

const CARD = {
  requestId: '33333333-3333-4333-8333-333333333333',
  expiresAt: new Date(Date.now() + 120_000).toISOString(),
  argsPreview: '{"item":"x"}',
  options: { allowChat: true, always: true, alwaysNeedsConfirmation: false },
};

function pluginLoop(invoke: Mock, wait: Mock): PluginToolLoopManager {
  return new PluginToolLoopManager(
    {
      resolve: vi.fn().mockResolvedValue({
        tools: [PLUGIN_TOOL],
        systemBlock: 'Use the plugin.',
        limits: { maxRounds: 3, maxCallsPerTurn: 6, timeoutMs: 30_000 },
        notices: [],
      }),
      invoke,
    } as unknown as PluginInvokePort,
    { wait } as unknown as PluginConsentPort,
    { emitPluginConsentRequested: vi.fn(), emitPluginConsentResolved: vi.fn() } as never,
  );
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

/** A lab step's context: the plugins, a card-capable client, and NO Stop signal of its own. */
const labContext = (): AssembledContext =>
  makeStopContext({
    pluginRefs: [{ installId: PLUGIN_TOOL.installId, label: 'Shop' }],
    pluginTurn: { threadId: STOP_THREAD, messageId: 'm1', runId: 'run-1' },
    platformCards: true,
  } as Partial<AssembledContext>);

/** The lab's model call: the same chokepoint call a gateway makes for Consensus, Escalation or a pipeline stage. */
const labCall = (harness: StopHarness): ReturnType<StopHarness['manager']['callProvider']> =>
  harness.manager.callProvider('OLLAMA', 'glm-5.3', labContext(), Date.now(), false);

const asked = {
  status: PluginInvokeStatus.CONSENT_REQUIRED,
  truncated: false,
  durationMs: 1,
  callId: 'chat-abc-123456',
  consent: CARD,
};

describe('Stop while a card waits, in a lab', () => {
  it('a Stop ends the wait, and no change is made', async () => {
    const invoke = vi.fn().mockResolvedValue(asked);
    const wait = vi.fn(() => new Promise<PluginConsentState>(() => {}));
    const harness = await buildStopHarness({ plugin: pluginLoop(invoke, wait) });
    // The lab run holds the thread's Stop key for the whole run, as `MediaFinalStepManager.runScoped` does.
    harness.stop.register(STOP_THREAD);
    provider.behave('whole-answer');
    provider.queue(toolCall);

    const pending = labCall(harness);
    await vi.waitFor(() => expect(wait).toHaveBeenCalledTimes(1));
    await harness.stop.cancel(STOP_THREAD);
    const response = await pending;

    expect(invoke).toHaveBeenCalledTimes(1);
    expect(response.pluginCalls?.[0]?.errorCode).toBe('PLUGIN_STOPPED');
  });

  it('a yes that arrives after the Stop runs nothing', async () => {
    const invoke = vi.fn(async (request: { consentRequestId?: string }) =>
      request.consentRequestId === undefined
        ? asked
        : { status: PluginInvokeStatus.OK, content: 'order made', truncated: false, durationMs: 1 },
    );
    const harnessRef: { current?: StopHarness } = {};
    const wait = vi.fn(async () => {
      await harnessRef.current?.stop.cancel(STOP_THREAD);
      return PluginConsentState.APPROVED;
    });
    const harness = await buildStopHarness({ plugin: pluginLoop(invoke, wait) });
    harnessRef.current = harness;
    harness.stop.register(STOP_THREAD);
    provider.behave('whole-answer');
    provider.queue(toolCall, finalAnswer);

    const response = await labCall(harness);

    expect(invoke).toHaveBeenCalledTimes(1);
    expect(response.pluginCalls?.[0]?.errorCode).toBe('PLUGIN_STOPPED');
  });

  it('with no Stop, a yes resumes the same call once', async () => {
    const invoke = vi.fn(async (request: { consentRequestId?: string }) =>
      request.consentRequestId === undefined
        ? asked
        : { status: PluginInvokeStatus.OK, content: 'order made', truncated: false, durationMs: 1 },
    );
    const wait = vi.fn(async () => PluginConsentState.APPROVED);
    const harness = await buildStopHarness({ plugin: pluginLoop(invoke, wait) });
    harness.stop.register(STOP_THREAD);
    provider.behave('whole-answer');
    provider.queue(toolCall, finalAnswer);

    const response = await labCall(harness);

    expect(invoke).toHaveBeenCalledTimes(2);
    expect(response.content).toContain('Done.');
  });
});

describe('a mistyped target id on a change, through the real chokepoint', () => {
  const mistyped = {
    ...toolCall,
    message: {
      ...toolCall.message,
      tool_calls: [
        {
          id: 'call-0',
          function: {
            name: PLUGIN_TOOL.nativeName,
            arguments: { operation: 'call', targetId: 'wrong-id', arguments: { item: 'x' } },
          },
        },
      ],
    },
  };
  const invokeOnce = () =>
    vi.fn(async (request: { consentRequestId?: string }) =>
      request.consentRequestId === undefined
        ? asked
        : { status: PluginInvokeStatus.OK, content: 'order made', truncated: false, durationMs: 1 },
    );

  it('asks permission once and makes the change once after the correction', async () => {
    const invoke = invokeOnce();
    const wait = vi.fn(async () => PluginConsentState.APPROVED);
    const harness = await buildStopHarness({ plugin: pluginLoop(invoke, wait) });
    provider.behave('whole-answer');
    provider.queue(mistyped, toolCall, finalAnswer);

    const response = await labCall(harness);

    expect(response.content).toContain('Done.');
    expect(wait).toHaveBeenCalledTimes(1);
    expect(invoke.mock.calls.filter(([request]) => request.consentRequestId)).toHaveLength(1);
    expect(provider.calls).toHaveLength(3);
  });

  it('a model that never gets it right ends with its own words, no raw error and no change', async () => {
    const invoke = invokeOnce();
    const harness = await buildStopHarness({ plugin: pluginLoop(invoke, vi.fn()) });
    provider.behave('whole-answer');
    const talking = {
      ...mistyped,
      message: { ...mistyped.message, content: 'I could not do it.' },
    };
    provider.queue(mistyped, mistyped, mistyped, talking);

    const response = await labCall(harness);

    expect(response.content).toContain('I could not do it.');
    expect(invoke).not.toHaveBeenCalled();
    expect(provider.calls).toHaveLength(4);
  });
});
