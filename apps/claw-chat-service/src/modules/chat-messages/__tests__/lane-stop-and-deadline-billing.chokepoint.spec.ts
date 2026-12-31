import { resetInternalHostAllowlist } from '@claw/shared-utilities';
import { vi } from 'vitest';

import { LaneTimeoutError } from '../../../common/errors';
import { LongOutputManager } from '../managers/long-output.manager';
import { ProviderCircuitBreakerManager } from '../managers/provider-circuit-breaker.manager';
import { SamplingParameterSupportManager } from '../managers/sampling-parameter-support.manager';
import {
  buildStopHarness,
  type FakeProvider,
  finalizedUsage,
  FIRST_WORDS,
  GENERATES_FOR_MS,
  makeStopContext,
  type ProviderBehaviour,
  releasedReason,
  startFakeProvider,
  STOP_THREAD,
  type StopHarness,
} from './helpers/stop-harness.helper';

// 2026-12-12: what a Stop or a lane's own deadline really does to a streamed Compare lane of a cloud provider, and
// what the user is billed. Real chokepoint, real Stop registry, real stream executor and HTTP client against one
// local provider that answers as told (nothing at all, headers only, first words, or whole).
//
//   - Stop, the provider has the request          -> request closed, hold finalized once on the prompt (+ text)
//   - lane deadline, no word reached the lane     -> request closed, hold released as TIMEOUT (nothing delivered)
//   - lane deadline, words already streamed       -> request closed, what streamed is billed (unchanged)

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
  SamplingParameterSupportManager.forgetAll();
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

const arrives = (count = 1): Promise<void> =>
  vi.waitFor(() => expect(provider.calls).toHaveLength(count), { timeout: 5_000, interval: 10 });

/** The provider request is closed by us, long before the model would have finished. */
const requestClosed = (index = 0): Promise<void> =>
  vi.waitFor(() => expect(provider.calls.at(index)?.closedByCaller).toBe(true), {
    timeout: GENERATES_FOR_MS - 500,
    interval: 10,
  });

function lane(
  harness: StopHarness,
  target: { provider: string; model: string },
  signal: AbortSignal,
): ReturnType<StopHarness['manager']['streamModelForLane']> {
  const laneId = `group-1:${target.provider}:${target.model}`;
  return harness.manager.streamModelForLane(
    target.provider,
    target.model,
    makeStopContext(),
    Date.now(),
    undefined,
    {
      threadId: STOP_THREAD,
      messageId: laneId,
      laneId,
      parallelGroupId: 'group-1',
      abortSignal: signal,
    },
  );
}

const OPENAI = { provider: 'OPENAI', model: 'gpt-4o' };

describe.each<[ProviderBehaviour, string]>([
  ['silent', 'the provider sent nothing, not even headers'],
  ['headers-only', 'the stream is open but no word has come'],
])('a streamed lane that is ended before its first word (%s: %s)', (behaviour) => {
  it('Stop closes the request and bills the prompt the provider had, once', async () => {
    const harness = await buildStopHarness();
    provider.behave(behaviour);
    harness.stop.register(STOP_THREAD);

    const pending = lane(harness, OPENAI, new AbortController().signal);
    await arrives();
    await harness.stop.cancel(STOP_THREAD);

    await requestClosed();
    await expect(pending).resolves.toMatchObject({ finishReason: 'cancelled', content: '' });
    const usage = finalizedUsage(harness);
    expect(usage.promptTokens).toBeGreaterThan(0);
    expect(usage.completionTokens).toBe(0);
    expect(harness.access.recordUsage).toHaveBeenCalledTimes(1);
  });

  it('the lane deadline closes the request and releases the hold as TIMEOUT', async () => {
    const harness = await buildStopHarness();
    provider.behave(behaviour);
    const deadline = new AbortController();

    const settled = lane(harness, OPENAI, deadline.signal).catch((error: unknown) => error);
    await arrives();
    deadline.abort(new LaneTimeoutError(25));

    await requestClosed();
    await expect(settled).resolves.toBeInstanceOf(Error);
    expect(releasedReason(harness)).toBe('TIMEOUT');
    expect(harness.access.recordUsage).not.toHaveBeenCalled();
  });
});

describe('a streamed lane whose words already reached the user', () => {
  it('the lane deadline closes the request and bills what streamed, once', async () => {
    const harness = await buildStopHarness();
    provider.behave('first-words');
    const deadline = new AbortController();

    const pending = lane(harness, OPENAI, deadline.signal);
    await arrives();
    await vi.waitFor(() => expect(harness.events.get('emitContentDelta')).toHaveBeenCalled(), {
      timeout: 5_000,
      interval: 5,
    });
    deadline.abort(new LaneTimeoutError(25));

    await requestClosed();
    await expect(pending).resolves.toMatchObject({
      finishReason: 'cancelled',
      content: FIRST_WORDS,
    });
    const usage = finalizedUsage(harness);
    expect(usage.promptTokens).toBeGreaterThan(0);
    expect(usage.completionTokens).toBeGreaterThan(0);
  });

  it('a lane nobody ends answers whole and is billed on what the provider measured', async () => {
    const harness = await buildStopHarness();
    provider.behave('first-words');
    harness.stop.register(STOP_THREAD);

    const response = await lane(harness, OPENAI, new AbortController().signal);

    expect(provider.calls[0]?.answered).toBe(true);
    expect(response.finishReason).not.toBe('cancelled');
    expect(response.content).toContain(FIRST_WORDS);
    expect(harness.access.finalizeCredit).toHaveBeenCalledTimes(1);
    expect(harness.access.releaseCredit).not.toHaveBeenCalled();
  });
});

describe('a native Gemini lane (answers whole, replayed as a stream)', () => {
  const GEMINI = { provider: 'GEMINI', model: 'gemini-2.5-flash' };

  beforeEach(() => {
    provider.behave('whole-answer');
    appConfigGet.mockReturnValue({
      CONNECTOR_SERVICE_URL: provider.origin,
      OLLAMA_GENERATE_TIMEOUT_MS: 10_000,
      INTER_SERVICE_AUTH_TOKEN: 't'.repeat(32),
      ENABLE_GEMINI_FILES_API: true,
      ENABLE_ANTHROPIC_NATIVE_PDF: false,
      CHAT_NATIVE_TOOL_CALLING_ENABLED: true,
      CHAT_TOOL_CATALOG_MAX_BYTES: 100_000,
    });
  });

  it('Stop closes the request, ends the lane as cancelled and bills the prompt, once', async () => {
    const harness = await buildStopHarness();
    harness.stop.register(STOP_THREAD);

    const pending = lane(harness, GEMINI, new AbortController().signal);
    await arrives();
    expect(provider.calls[0]?.path).toContain(':generateContent');
    await harness.stop.cancel(STOP_THREAD);

    await requestClosed();
    await expect(pending).resolves.toMatchObject({ finishReason: 'cancelled', content: '' });
    const usage = finalizedUsage(harness);
    expect(usage.promptTokens).toBeGreaterThan(0);
    expect(usage.completionTokens).toBe(0);
  });

  it('the lane deadline closes the request and releases the hold as TIMEOUT', async () => {
    const harness = await buildStopHarness();
    const deadline = new AbortController();

    const settled = lane(harness, GEMINI, deadline.signal).catch((error: unknown) => error);
    await arrives();
    deadline.abort(new LaneTimeoutError(25));

    await requestClosed();
    await expect(settled).resolves.toBeInstanceOf(Error);
    expect(releasedReason(harness)).toBe('TIMEOUT');
  });

  it('a lane nobody ends answers whole and is billed on what the provider measured', async () => {
    const harness = await buildStopHarness();
    harness.stop.register(STOP_THREAD);

    const response = await lane(harness, GEMINI, new AbortController().signal);

    expect(response.finishReason).not.toBe('cancelled');
    expect(harness.access.finalizeCredit).toHaveBeenCalledTimes(1);
    expect(harness.access.releaseCredit).not.toHaveBeenCalled();
  });
});

describe('a Stop while a long answer is being continued', () => {
  it('keeps the continuation words the user saw, and bills exactly those', async () => {
    const harness = await buildStopHarness();
    provider.behave('first-words');
    const out = new LongOutputManager(harness.manager, { append: vi.fn() } as never);
    harness.stop.register(STOP_THREAD);

    const pending = out.completeWith(
      {
        response: {
          content: 'first half. ',
          provider: OPENAI.provider,
          model: OPENAI.model,
          latencyMs: 1,
          usedFallback: false,
          finishReason: 'length',
        },
        context: makeStopContext(),
        threadId: STOP_THREAD,
        anchor: undefined,
        stopped: () => false,
      },
      () => lane(harness, OPENAI, new AbortController().signal),
    );
    await vi.waitFor(() => expect(harness.events.get('emitContentDelta')).toHaveBeenCalled(), {
      timeout: 5_000,
      interval: 5,
    });
    await harness.stop.cancel(STOP_THREAD);

    await expect(pending).resolves.toMatchObject({
      content: `first half. ${FIRST_WORDS}`,
      finishReason: 'cancelled',
    });
    expect(finalizedUsage(harness).completionTokens).toBe(Math.ceil(FIRST_WORDS.length / 4));
  });
});

describe('a Stop while a whole answer is being replayed', () => {
  it('bills the words shown, not the whole answer the model produced', async () => {
    appConfigGet.mockReturnValue({
      CONNECTOR_SERVICE_URL: provider.origin,
      OLLAMA_GENERATE_TIMEOUT_MS: 10_000,
      INTER_SERVICE_AUTH_TOKEN: 't'.repeat(32),
      ENABLE_GEMINI_FILES_API: true,
      ENABLE_ANTHROPIC_NATIVE_PDF: false,
      CHAT_NATIVE_TOOL_CALLING_ENABLED: true,
      CHAT_TOOL_CATALOG_MAX_BYTES: 100_000,
    });
    const harness = await buildStopHarness();
    const whole = 'word '.repeat(600);
    provider.behave('whole-answer');
    provider.queue({
      candidates: [{ content: { parts: [{ text: whole }] }, finishReason: 'STOP' }],
      usageMetadata: { promptTokenCount: 40, candidatesTokenCount: 750 },
    });

    harness.stop.register(STOP_THREAD);
    const pending = lane(
      harness,
      { provider: 'GEMINI', model: 'gemini-2.5-flash' },
      new AbortController().signal,
    );
    await vi.waitFor(() => expect(harness.events.get('emitContentDelta')).toHaveBeenCalled(), {
      timeout: 5_000,
      interval: 2,
    });
    await harness.stop.cancel(STOP_THREAD);

    const response = await pending;
    expect(response.content.length).toBeLessThan(whole.length);
    expect(finalizedUsage(harness).completionTokens).toBe(Math.ceil(response.content.length / 4));
  });
});

describe('a call the Stop ended before its request could leave', () => {
  it('a buffered call stopped between its hold and its request sends nothing and releases the hold as CANCELLED', async () => {
    const harness = await buildStopHarness();
    provider.behave('whole-answer');
    harness.stop.register(STOP_THREAD);
    // The user presses Stop while the credit hold is being taken: the request has not left.
    harness.access.reserveCredit.mockImplementationOnce(async () => {
      await harness.stop.cancel(STOP_THREAD);
      return harness.access.hold;
    });

    const response = await harness.manager.callProvider(
      OPENAI.provider,
      OPENAI.model,
      makeStopContext(),
      Date.now(),
      false,
    );

    expect(provider.calls).toHaveLength(0);
    expect(response).toMatchObject({ finishReason: 'cancelled', content: '' });
    expect(releasedReason(harness)).toBe('CANCELLED');
    expect(harness.access.recordUsage).not.toHaveBeenCalled();
  });

  it('a streamed lane whose request never left gives the hold back as CANCELLED, and counts nothing', async () => {
    const harness = await buildStopHarness();
    const transport = (
      harness.manager as unknown as {
        streamTransport: { runExecutor: (...args: unknown[]) => Promise<unknown> };
      }
    ).streamTransport;
    vi.spyOn(transport, 'runExecutor').mockResolvedValue({
      content: '',
      provider: OPENAI.provider,
      model: OPENAI.model,
      inputTokens: 0,
      outputTokens: 0,
      latencyMs: 1,
      finishReason: 'cancelled',
      usedFallback: false,
      requestNeverSent: true,
    });

    const response = await lane(harness, OPENAI, new AbortController().signal);

    expect(response.finishReason).toBe('cancelled');
    expect(releasedReason(harness)).toBe('CANCELLED');
    expect(harness.access.recordUsage).not.toHaveBeenCalled();
  });
});
