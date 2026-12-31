import { describe, expect, it } from 'vitest';

import type { LlmResponse } from '../../types/execution.types';
import type { StreamExecutionResult } from '../../types/stream-execution.types';
import { stoppedReplayResponse } from '../stopped-replay.utility';

const buffered = (overrides: Partial<LlmResponse> = {}): LlmResponse => ({
  content: 'x'.repeat(400),
  provider: 'GEMINI',
  model: 'm',
  latencyMs: 1,
  usedFallback: false,
  inputTokens: 40,
  outputTokens: 100,
  ...overrides,
});

const shown = (content: string, reasoning = ''): StreamExecutionResult =>
  ({ content, reasoning, cancelled: true }) as StreamExecutionResult;

describe('stoppedReplayResponse', () => {
  it('bills the shown words, not the whole answer', () => {
    expect(stoppedReplayResponse(buffered(), shown('x'.repeat(40))).outputTokens).toBe(10);
  });

  it('keeps thinking the provider never showed on the bill', () => {
    const reply = buffered({ outputTokens: 600, reasoningTokens: 500 });
    expect(stoppedReplayResponse(reply, shown('x'.repeat(40))).outputTokens).toBe(510);
  });

  it('keeps only the unshown part of the thinking apart from the shown thinking', () => {
    const reply = buffered({
      outputTokens: 600,
      reasoningTokens: 500,
      reasoning: 'r'.repeat(80),
    });
    const stopped = stoppedReplayResponse(reply, shown('', 'r'.repeat(40)));
    expect(stopped.outputTokens).toBe(490);
  });

  it('never bills more than the provider reported', () => {
    const reply = buffered({ outputTokens: 5 });
    expect(stoppedReplayResponse(reply, shown('x'.repeat(400))).outputTokens).toBe(5);
  });

  it('estimates the shown words when the provider reported no usage', () => {
    const reply = buffered({ outputTokens: undefined });
    expect(stoppedReplayResponse(reply, shown('x'.repeat(40))).outputTokens).toBe(10);
  });
});
