import { type Mock, vi } from 'vitest';

import { AppConfig } from '../../../app/config/app.config';
import { LaneTimeoutError } from '../../../common/errors';
import { ParallelExecutionManager } from '../managers/parallel-execution.manager';
import type { AssembledContext } from '../types/context.types';
import type { LlmResponse } from '../types/execution.types';
import type { ParallelModelResponse, ParallelModelTarget } from '../types/parallel.types';
import type { StreamContext } from '../types/stream-execution.types';

// 2026-11-29: a Compare lane that runs out of time is shown as timed out, and
// its provider request must stop too. Before this, the race returned the
// timeout while the lane's stream kept running to the end, so the model kept
// generating (and the whole answer was billed) for a lane nobody waited for.

const LANE_TIMEOUT_MS = 40;

vi.spyOn(AppConfig, 'get').mockReturnValue({
  OLLAMA_GENERATE_TIMEOUT_MS: LANE_TIMEOUT_MS,
} as ReturnType<typeof AppConfig.get>);

type ExecuteWithTimeout = (
  target: ParallelModelTarget,
  context: AssembledContext,
  threadSettings: undefined,
  parallelGroupId: string,
  threadId: string,
  laneHold: undefined,
) => Promise<ParallelModelResponse>;

const context = {
  userId: 'user-1',
  threadMessages: [{ role: 'USER', content: 'Compare these two answers please.' }],
  fileContents: [],
} as unknown as AssembledContext;

const answer = (content: string, finishReason = 'stop'): LlmResponse => ({
  content,
  provider: 'GEMINI',
  model: 'gemini-x',
  inputTokens: 10,
  outputTokens: 5,
  latencyMs: 5,
  finishReason,
  usedFallback: false,
});

/** A lane that keeps "generating" until its signal aborts, then answers as a cancelled stream would. */
function hangingLane(seen: StreamContext[]): Mock {
  return vi.fn(
    async (
      _provider: string,
      _model: string,
      _context: AssembledContext,
      _start: number,
      _settings: undefined,
      streamContext: StreamContext,
    ): Promise<LlmResponse> => {
      seen.push(streamContext);
      return new Promise((resolve) => {
        streamContext.abortSignal?.addEventListener(
          'abort',
          () => resolve(answer('partial', 'cancelled')),
          { once: true },
        );
      });
    },
  );
}

function build(streamModelForLane: Mock): ExecuteWithTimeout {
  const manager = new ParallelExecutionManager(
    { streamModelForLane } as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
  );
  const target = manager as unknown as { executeWithTimeout: ExecuteWithTimeout };
  return target.executeWithTimeout.bind(manager);
}

describe('Compare lane timeout aborts the lane provider stream', () => {
  it('a lane that runs out of time is reported as timed out AND its stream signal aborts', async () => {
    const seen: StreamContext[] = [];
    const executeWithTimeout = build(hangingLane(seen));

    const result = await executeWithTimeout(
      { provider: 'GEMINI', model: 'gemini-x' },
      context,
      undefined,
      'group-1',
      'thread-1',
      undefined,
    );

    expect(result.status).toBe('timeout');
    expect(result.errorMessage).toBe(
      `Model execution timed out after ${String(LANE_TIMEOUT_MS)}ms`,
    );
    expect(seen).toHaveLength(1);
    const lane = seen[0];
    expect(lane?.laneId).toBe('group-1:GEMINI:gemini-x');
    expect(lane?.abortSignal?.aborted).toBe(true);
    expect(lane?.abortSignal?.reason).toBeInstanceOf(LaneTimeoutError);
    expect((lane?.abortSignal?.reason as LaneTimeoutError).timeoutMs).toBe(LANE_TIMEOUT_MS);
  });

  it('a lane that answers in time is never aborted, even after the timeout would have fired', async () => {
    const seen: StreamContext[] = [];
    const streamModelForLane = vi.fn(
      async (
        _provider: string,
        _model: string,
        _context: AssembledContext,
        _start: number,
        _settings: undefined,
        streamContext: StreamContext,
      ): Promise<LlmResponse> => {
        seen.push(streamContext);
        return answer('A complete answer to the question that was asked.');
      },
    );
    const executeWithTimeout = build(streamModelForLane);

    const result = await executeWithTimeout(
      { provider: 'GEMINI', model: 'gemini-x' },
      context,
      undefined,
      'group-1',
      'thread-1',
      undefined,
    );
    await new Promise((resolve) => setTimeout(resolve, LANE_TIMEOUT_MS * 3));

    expect(result.status).toBe('completed');
    expect(result.content).toBe('A complete answer to the question that was asked.');
    expect(seen[0]?.abortSignal?.aborted).toBe(false);
  });

  it('each lane has its own signal: a slow lane is aborted, a fast one is not', async () => {
    const seen: StreamContext[] = [];
    const hang = hangingLane(seen);
    const streamModelForLane = vi.fn(
      async (
        provider: string,
        model: string,
        laneContext: AssembledContext,
        start: number,
        settings: undefined,
        streamContext: StreamContext,
      ): Promise<LlmResponse> => {
        if (model === 'slow') {
          return hang(
            provider,
            model,
            laneContext,
            start,
            settings,
            streamContext,
          ) as Promise<LlmResponse>;
        }
        seen.push(streamContext);
        return answer('A complete answer to the question that was asked.');
      },
    );
    const executeWithTimeout = build(streamModelForLane);

    const [slow, fast] = await Promise.all([
      executeWithTimeout(
        { provider: 'GEMINI', model: 'slow' },
        context,
        undefined,
        'g',
        't',
        undefined,
      ),
      executeWithTimeout(
        { provider: 'GEMINI', model: 'fast' },
        context,
        undefined,
        'g',
        't',
        undefined,
      ),
    ]);

    expect(slow?.status).toBe('timeout');
    expect(fast?.status).toBe('completed');
    const slowLane = seen.find((lane) => lane.laneId === 'g:GEMINI:slow');
    const fastLane = seen.find((lane) => lane.laneId === 'g:GEMINI:fast');
    expect(slowLane?.abortSignal?.aborted).toBe(true);
    expect(fastLane?.abortSignal?.aborted).toBe(false);
  });
});
