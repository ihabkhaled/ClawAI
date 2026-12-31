import { resetInternalHostAllowlist } from '@claw/shared-utilities';
import { vi } from 'vitest';

import { JudgeRefereeManager } from '../managers/judge-referee.manager';
import { ProviderCircuitBreakerManager } from '../managers/provider-circuit-breaker.manager';
import {
  buildStopHarness,
  type FakeProvider,
  fakeStreamService,
  makeStopContext,
  startFakeProvider,
  STOP_THREAD,
  type StopHarness,
} from './helpers/stop-harness.helper';

// A Stop during the review of an answer ends the whole review: no judge and no revision is called (or paid) after it.
// Real review pipeline, chokepoint, Stop registry and HTTP client against one local provider.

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
  appConfigGet.mockReturnValue({
    CONNECTOR_SERVICE_URL: provider.origin,
    OLLAMA_GENERATE_TIMEOUT_MS: 10_000,
    INTER_SERVICE_AUTH_TOKEN: 't'.repeat(32),
    ENABLE_GEMINI_FILES_API: false,
    ENABLE_ANTHROPIC_NATIVE_PDF: false,
    CHAT_NATIVE_TOOL_CALLING_ENABLED: true,
    CHAT_TOOL_CATALOG_MAX_BYTES: 100_000,
  });
});

const whole = (content: string): Record<string, unknown> => ({
  choices: [{ message: { content }, finish_reason: 'stop' }],
  usage: { prompt_tokens: 40, completion_tokens: 20 },
});

type ReviewPipeline = {
  judgeRefereeManager: JudgeRefereeManager;
  runJudgeRefereePipeline: (...args: unknown[]) => Promise<unknown>;
};

function review(harness: StopHarness): Promise<unknown> {
  const judge = new JudgeRefereeManager(fakeStreamService(harness.events), {
    resolveDefaultModel: vi.fn().mockResolvedValue('gpt-4o'),
  } as never);
  judge.setExecutionManager(harness.manager);
  const pipeline = harness.manager as unknown as ReviewPipeline;
  pipeline.judgeRefereeManager = judge;
  return pipeline.runJudgeRefereePipeline(
    {
      content: 'Paris is the capital of France.',
      provider: 'OPENAI',
      model: 'gpt-4o',
      latencyMs: 1,
      usedFallback: false,
    },
    makeStopContext(),
    {
      messageId: 'm1',
      threadId: STOP_THREAD,
      judgeEnabled: true,
      criticEnabled: true,
      criticModel: 'OPENAI:gpt-4o-mini',
      routingMode: 'MANUAL_MODEL',
    },
    { judgeModel: 'OPENAI:gpt-4o' },
  );
}

describe('a Stop during the review of an answer', () => {
  it('stopped during the critic: the judge is not called or billed', async () => {
    const harness = await buildStopHarness();
    provider.behave('whole-answer');

    const pending = review(harness);
    await vi.waitFor(() => expect(provider.calls).toHaveLength(1), { timeout: 5_000 });
    await expect(harness.stop.cancel(STOP_THREAD)).resolves.toBe(true);
    await pending;

    expect(provider.calls).toHaveLength(1);
    // Only the critic the provider had is settled; a hold taken after the Stop goes back.
    expect(harness.access.finalizeCredit).toHaveBeenCalledTimes(1);
    for (const call of harness.access.releaseCredit.mock.calls) {
      expect(call[1]).toBe('CANCELLED');
    }
  });

  it('stopped during the critic: no revision is called, even when the judge would ask for one', async () => {
    const harness = await buildStopHarness();
    provider.behave('whole-answer');

    const pending = review(harness);
    await vi.waitFor(() => expect(provider.calls).toHaveLength(1), { timeout: 5_000 });
    provider.queue(
      whole('{"decision":"REVISE","confidence":0.9,"reasoning":"weak","response":""}'),
      whole('A revised answer.'),
    );
    await harness.stop.cancel(STOP_THREAD);
    await pending;

    expect(provider.calls).toHaveLength(1);
    expect(harness.access.finalizeCredit).toHaveBeenCalledTimes(1);
  });
});
