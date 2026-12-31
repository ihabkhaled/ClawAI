import { AiStreamProtocol } from '../../../../common/enums';
import { httpStream } from '../../../../common/utilities';
import { ProviderStreamExecutor } from '../../managers/provider-stream-executor.manager';
import type { ChatStreamService } from '../../services/chat-stream.service';
import type { StreamExecutionResult } from '../../types/stream-execution.types';

vi.mock('../../../../common/utilities', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  httpStream: vi.fn(),
}));

const stream = {
  emitStreamLifecycle: vi.fn(),
  emitReasoningDelta: vi.fn(),
  emitContentDelta: vi.fn(),
  emitMetrics: vi.fn(),
} as Partial<ChatStreamService> as ChatStreamService;

const frame = (delta: Record<string, string>): string =>
  `data: ${JSON.stringify({ choices: [{ delta }] })}\n\n`;

/** Streams each delta 3 seconds after the one before it, on a fake clock. */
async function run(deltas: Record<string, string>[]): Promise<StreamExecutionResult> {
  async function* chunks(): AsyncGenerator<string> {
    for (const delta of deltas) {
      yield frame(delta);
      vi.advanceTimersByTime(3000);
    }
  }
  vi.mocked(httpStream).mockResolvedValue({ ok: true, status: 200, chunks: chunks() });
  return new ProviderStreamExecutor(stream).run({
    threadId: 't',
    provider: 'p',
    model: 'm',
    url: 'http://provider.test',
    body: {},
    protocol: AiStreamProtocol.OPENAI_SSE,
    startMs: Date.now(),
    promptTokensEstimate: 1,
    timeoutMs: 1000,
    abortSignal: new AbortController().signal,
  });
}

describe('measured reasoning duration on a provider stream', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('runs from the first thinking to the first answer text', async () => {
    const result = await run([
      { reasoning_content: 'a' },
      { reasoning_content: 'b' },
      { content: 'answer' },
    ]);

    expect(result.reasoningDurationMs).toBe(6000);
  });

  it('is absent when the model did not think', async () => {
    const result = await run([{ content: 'answer' }, { content: ' more' }]);

    expect(result.reasoningDurationMs).toBeUndefined();
  });
});
