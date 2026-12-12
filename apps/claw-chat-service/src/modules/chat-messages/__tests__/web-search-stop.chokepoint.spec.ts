import { resetInternalHostAllowlist } from '@claw/shared-utilities';
import { vi } from 'vitest';

import { ProviderCircuitBreakerManager } from '../managers/provider-circuit-breaker.manager';
import { SamplingParameterSupportManager } from '../managers/sampling-parameter-support.manager';
import {
  buildStopHarness,
  type FakeProvider,
  makeStopContext,
  startFakeProvider,
  STOP_THREAD,
  type StopHarness,
} from './helpers/stop-harness.helper';

// 2026-12-12: the model's web search inside the Ollama Cloud crawled-page loop, ended by Stop while research-service
// is still searching. The search request used to be left open until its own timeout (research-service bills each of
// its provider calls), and a search that had not started was still sent and counted after the Stop. Real chokepoint,
// real Stop registry and real HTTP against one local fake of the model and of research-service.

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

const RESEARCH_PATH = '/api/v1/internal/research/runs';
const HOSTED_SEARCH_PATH = '/web_search';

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
    RESEARCH_SERVICE_URL: provider.origin,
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

const toolCallTurn = (name: string, args: Record<string, unknown>): Record<string, unknown> => ({
  model: 'glm-5.3',
  message: {
    role: 'assistant',
    content: '',
    tool_calls: [{ id: 'call-1', function: { name, arguments: args } }],
  },
  done: true,
  done_reason: 'stop',
  prompt_eval_count: 40,
  eval_count: 20,
});

const crawlTurn = (harness: StopHarness): ReturnType<StopHarness['manager']['execute']> =>
  harness.manager.execute(
    {
      messageId: 'm1',
      threadId: STOP_THREAD,
      selectedProvider: 'OLLAMA',
      selectedModel: 'glm-5.3',
      routingMode: 'MANUAL_MODEL',
      timestamp: new Date().toISOString(),
    },
    makeStopContext(),
    undefined,
    {
      pages: [{ url: 'https://example.com/a', title: 'A', content: 'Page A text' }],
    } as unknown as Parameters<StopHarness['manager']['execute']>[3],
  );

const pathsSeen = (): string[] => provider.calls.map((call) => call.path);

describe('web Stop on the model web search of the crawled-page loop', () => {
  it('closes the research-service search in flight and sends no hosted search after it', async () => {
    const harness = await buildStopHarness();
    provider.behave('whole-answer');
    provider.behaveOn(RESEARCH_PATH, 'silent');
    provider.queue(toolCallTurn('web_search', { query: 'write-ahead log' }));

    const pending = crawlTurn(harness);
    await vi.waitFor(
      () => expect(pathsSeen().some((path) => path.includes(RESEARCH_PATH))).toBe(true),
      {
        timeout: 5_000,
        interval: 10,
      },
    );
    const search = provider.calls.find((call) => call.path.includes(RESEARCH_PATH));
    const wasRunning = await harness.stop.cancel(STOP_THREAD);

    expect(wasRunning).toBe(true);
    await vi.waitFor(() => expect(search?.closedByCaller).toBe(true), {
      timeout: 1_000,
      interval: 10,
    });
    await expect(pending).resolves.toMatchObject({ finishReason: 'cancelled' });
    // The model turn, then the one research-service search; never the hosted fallback, never another model turn.
    expect(provider.calls).toHaveLength(2);
    expect(pathsSeen().some((path) => path.includes(HOSTED_SEARCH_PATH))).toBe(false);
    // The model's first turn was paid for and settled once; the stopped loop took no further hold.
    expect(harness.access.reserveCredit).toHaveBeenCalledTimes(1);
    expect(harness.access.finalizeCredit).toHaveBeenCalledTimes(1);
    expect(harness.access.releaseCredit).not.toHaveBeenCalled();
    // research-service meters its own provider calls, and none was counted here for a search that was stopped.
    expect(harness.access.recordFeatureUsage).not.toHaveBeenCalled();
  });

  it('a search nobody stops is answered by research-service and the loop goes on', async () => {
    const harness = await buildStopHarness();
    provider.behave('whole-answer');
    provider.behaveOn(RESEARCH_PATH, 'whole-answer');
    provider.queue(
      toolCallTurn('web_search', { query: 'write-ahead log' }),
      {
        id: 'run-1',
        status: 'COMPLETED',
        bundle: { items: [], providerSelection: { attemptedProviders: [] }, warnings: [] },
      },
      {
        model: 'glm-5.3',
        message: { role: 'assistant', content: 'A write-ahead log records changes first.' },
        done: true,
        done_reason: 'stop',
        prompt_eval_count: 60,
        eval_count: 30,
      },
    );

    const response = await crawlTurn(harness);

    expect(response.finishReason).not.toBe('cancelled');
    expect(response.content).toContain('write-ahead log');
    expect(pathsSeen().some((path) => path.includes(RESEARCH_PATH))).toBe(true);
  });
});
