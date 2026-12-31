import { ProviderStreamExecutor } from '../../managers/provider-stream-executor.manager';
import type { ChatStreamService } from '../../services/chat-stream.service';
import type { LlmResponse } from '../../types/execution.types';
import { buildReasoningMetaPart } from '../answer-outcome-metadata.utility';
import {
  joinedReasoningDuration,
  measuredReasoningSpan,
  reasoningDurationOf,
} from '../reasoning-duration.utility';

const response = (extra: Partial<LlmResponse>): LlmResponse => ({
  content: 'answer',
  provider: 'p',
  model: 'm',
  latencyMs: 10,
  usedFallback: false,
  ...extra,
});

describe('reasoning duration', () => {
  it('is left out when unknown or zero', () => {
    expect(reasoningDurationOf({})).toEqual({});
    expect(reasoningDurationOf({ reasoningDurationMs: 0 })).toEqual({});
    expect(measuredReasoningSpan({ reasoningStartedAtMs: 5 })).toEqual({});
    expect(measuredReasoningSpan({ reasoningStartedAtMs: 5, reasoningEndedAtMs: 5 })).toEqual({});
    expect(measuredReasoningSpan({ reasoningStartedAtMs: 5, reasoningEndedAtMs: 905 })).toEqual({
      reasoningDurationMs: 900,
    });
  });

  it('is stored only next to stored reasoning', () => {
    expect(
      buildReasoningMetaPart(response({ reasoning: 'why', reasoningDurationMs: 1200 })),
    ).toEqual({ reasoning: 'why', reasoningDurationMs: 1200 });
    expect(buildReasoningMetaPart(response({ reasoningDurationMs: 1200 }))).toEqual({});
    expect(buildReasoningMetaPart(response({ reasoning: 'why' }))).toEqual({ reasoning: 'why' });
  });

  it('adds two joined passes only when both were measured', () => {
    const timed = response({ reasoning: 'a', reasoningDurationMs: 1000 });
    expect(joinedReasoningDuration(timed, timed)).toEqual({ reasoningDurationMs: 2000 });
    expect(joinedReasoningDuration(timed, response({}))).toEqual({ reasoningDurationMs: 1000 });
    expect(joinedReasoningDuration(timed, response({ reasoning: 'b' }))).toEqual({});
    expect(joinedReasoningDuration(response({}), timed)).toEqual({ reasoningDurationMs: 1000 });
  });

  it('is never measured on a simulated replay', async () => {
    const stream = {
      emitStreamLifecycle: vi.fn(),
      emitReasoningDelta: vi.fn(),
      emitContentDelta: vi.fn(),
      emitMetrics: vi.fn(),
    } as Partial<ChatStreamService> as ChatStreamService;

    const result = await new ProviderStreamExecutor(stream).runSimulated({
      threadId: 't',
      provider: 'p',
      model: 'm',
      fullContent: 'answer',
      reasoningContent: 'thinking',
      startMs: Date.now(),
      promptTokensEstimate: 1,
    });

    expect(result.reasoning).toBe('thinking');
    expect(result.reasoningDurationMs).toBeUndefined();
  });
});
