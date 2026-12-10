import { LiveChunkOutcome } from '../../../../common/enums/live-chunk-outcome.enum';
import { LiveRunFailureCode } from '../../../../common/enums/live-run-failure-code.enum';
import { LiveMode, LiveRunStatus, LiveSourceKind } from '../../../../generated/prisma';
import { LiveScanRefusalReason } from '../../../file-scan/enums/live-scan-refusal-reason.enum';
import { LiveScanRefusalError } from '../../../file-scan/errors/live-scan-refusal.error';
import {
  WORKER_MAX_POLL_FAILURES,
  WORKER_POLL_MS,
  WORKER_SCAN_UNAVAILABLE_CEILING_MS,
} from '../../constants/processing.constants';
import { LeaseLostError, LiveRunFatalError } from '../../errors/processing.errors';
import { RunWorker } from '../run-worker';

const context = {
  lease: { runId: 'run-1', generation: 3 },
  streamId: 'st1',
  mode: LiveMode.AUDIO,
  sourceKind: LiveSourceKind.FIXTURE,
  sourceUrl: 'fixture:live-demo',
  declaredHost: null,
  startedAt: new Date(),
};

describe('RunWorker', () => {
  const deps = {
    writer: { renew: vi.fn(), recordWork: vi.fn() },
    lifecycle: { activate: vi.fn(), setStatus: vi.fn(), finish: vi.fn() },
    transcripts: { handleChunk: vi.fn() },
    summaries: {
      shouldSummarize: vi.fn(() => false),
      summarize: vi.fn(),
      summarizeFinal: vi.fn(),
      maybeSnapshot: vi.fn(),
    },
    translations: {
      enqueueCaption: vi.fn(),
      flushCaptions: vi.fn(),
      translateCard: vi.fn(),
      dropRun: vi.fn(),
    },
    vision: { maybeSample: vi.fn() },
    reports: { writeReport: vi.fn() },
    contexts: { refresh: vi.fn(async () => {}), write: vi.fn(async () => {}) },
  };
  const source = { poll: vi.fn(), dispose: vi.fn() };
  const worker = (): RunWorker => new RunWorker(deps as never, context, source as never);
  const chunk = { wav: Buffer.alloc(1), startAt: 0, endAt: 6000 };

  beforeEach(() => {
    vi.resetAllMocks();
    deps.summaries.shouldSummarize.mockReturnValue(false);
    deps.contexts.refresh.mockResolvedValue(undefined);
    deps.contexts.write.mockResolvedValue(undefined);
    deps.writer.renew.mockResolvedValue(LiveRunStatus.ACTIVE);
    source.poll.mockResolvedValue({ chunks: [], ended: false, latestSegmentFile: null });
  });

  it('STOPPING (last viewer gone) → STOPPED with NO_VIEWERS, then cleans up', async () => {
    deps.writer.renew.mockResolvedValueOnce(LiveRunStatus.STOPPING);
    await worker().run();
    expect(deps.lifecycle.activate).toHaveBeenCalledWith(context);
    expect(deps.lifecycle.finish).toHaveBeenCalledWith(
      context,
      LiveRunStatus.STOPPED,
      'NO_VIEWERS',
      0,
    );
    expect(source.poll).not.toHaveBeenCalled();
    expect(source.dispose).toHaveBeenCalled();
    expect(deps.translations.dropRun).toHaveBeenCalledWith('run-1');
  });

  it('transcribes each chunk, queues captions and runs background steps', async () => {
    const line = { id: 's', seq: 0, startAt: 0, endAt: 6000, text: 'hi', language: 'en' };
    source.poll.mockResolvedValueOnce({
      chunks: [chunk, chunk],
      ended: false,
      latestSegmentFile: '/tmp/x',
    });
    deps.transcripts.handleChunk
      .mockResolvedValueOnce({ outcome: LiveChunkOutcome.TEXT, line })
      .mockResolvedValueOnce({ outcome: LiveChunkOutcome.SILENCE, line: null });
    deps.summaries.shouldSummarize.mockReturnValueOnce(true);
    deps.summaries.summarize.mockResolvedValueOnce([]);
    const runner = worker();
    await expect(runner.iterate()).resolves.toBe(false);
    await new Promise((resolve) => setImmediate(resolve));
    expect(deps.transcripts.handleChunk).toHaveBeenCalledTimes(2);
    // Speech and silence are both delivered work: billing may run.
    expect(deps.writer.recordWork).toHaveBeenCalledTimes(2);
    expect(deps.translations.enqueueCaption).toHaveBeenCalledWith('run-1', line);
    // Cards are translated inside summarize, before they are published.
    expect(deps.summaries.summarize).toHaveBeenCalledWith(context, expect.anything());
    expect(deps.translations.translateCard).not.toHaveBeenCalled();
    expect(deps.vision.maybeSample).toHaveBeenCalledWith(context, expect.anything(), '/tmp/x');
    expect(deps.summaries.maybeSnapshot).toHaveBeenCalled();
  });

  it('a short video that ends on its first poll still gets a summary card before the final', async () => {
    deps.writer.renew.mockResolvedValue(LiveRunStatus.ACTIVE);
    deps.transcripts.handleChunk.mockImplementation(
      (_context: unknown, memory: { pendingFirst: unknown }) => {
        memory.pendingFirst = { id: 'line-1' };
        return Promise.resolve({ outcome: 'COMMITTED' });
      },
    );
    source.poll.mockResolvedValueOnce({
      chunks: [chunk],
      ended: true,
      latestSegmentFile: '/tmp/f.jpg',
    });
    await worker().run();
    expect(deps.summaries.summarize).toHaveBeenCalledTimes(1);
    expect(deps.vision.maybeSample).toHaveBeenCalledWith(context, expect.anything(), '/tmp/f.jpg');
    const summarizeOrder = deps.summaries.summarize.mock.invocationCallOrder[0] ?? 0;
    const finalOrder = deps.summaries.summarizeFinal.mock.invocationCallOrder[0] ?? 0;
    expect(summarizeOrder).toBeLessThan(finalOrder);
  });

  it('writes the video report after the final card, and still ends when the report fails', async () => {
    deps.writer.renew.mockResolvedValue(LiveRunStatus.ACTIVE);
    source.poll.mockResolvedValueOnce({ chunks: [], ended: true, latestSegmentFile: null });
    deps.reports.writeReport.mockRejectedValueOnce(new Error('model down'));
    await worker().run();
    const finalOrder = deps.summaries.summarizeFinal.mock.invocationCallOrder[0] ?? 0;
    const reportOrder = deps.reports.writeReport.mock.invocationCallOrder[0] ?? 0;
    expect(finalOrder).toBeLessThan(reportOrder);
    expect(deps.lifecycle.finish).toHaveBeenCalledWith(
      context,
      LiveRunStatus.ENDED,
      'SOURCE_ENDED',
      0,
    );
  });

  // 2026-11-29: research ran longer than the 15 s lease, a second worker claimed the run and the
  // context card was lost.
  it('keeps renewing the lease while the end work runs, and stops afterwards', async () => {
    vi.useFakeTimers();
    try {
      source.poll.mockResolvedValueOnce({ chunks: [], ended: true, latestSegmentFile: null });
      deps.contexts.write.mockImplementation(
        () => new Promise<void>((resolve) => setTimeout(resolve, 60_000)),
      );
      const running = worker().run();
      await vi.advanceTimersByTimeAsync(60_000);
      await running;
      const renewals = deps.writer.renew.mock.calls.length;
      expect(renewals).toBeGreaterThanOrEqual(12);
      await vi.advanceTimersByTimeAsync(60_000);
      expect(deps.writer.renew).toHaveBeenCalledTimes(renewals);
    } finally {
      vi.useRealTimers();
    }
  });

  it('never re-summarizes at the end when everything was already summarized', async () => {
    deps.writer.renew.mockResolvedValue(LiveRunStatus.ACTIVE);
    source.poll.mockResolvedValueOnce({ chunks: [], ended: true, latestSegmentFile: null });
    await worker().run();
    expect(deps.summaries.summarize).not.toHaveBeenCalled();
  });

  it('source end → final summary, ENDED with SOURCE_ENDED', async () => {
    source.poll.mockResolvedValueOnce({ chunks: [], ended: true, latestSegmentFile: null });
    await worker().run();
    expect(deps.translations.flushCaptions).toHaveBeenCalledWith(context, true);
    expect(deps.summaries.summarizeFinal).toHaveBeenCalledWith(context, expect.anything());
    expect(deps.lifecycle.finish).toHaveBeenCalledWith(
      context,
      LiveRunStatus.ENDED,
      'SOURCE_ENDED',
      0,
    );
  });

  it('a lost lease exits silently without touching the run', async () => {
    deps.writer.renew.mockRejectedValueOnce(new LeaseLostError());
    await worker().run();
    expect(deps.lifecycle.finish).not.toHaveBeenCalled();
    expect(source.dispose).toHaveBeenCalled();
  });

  it('any other error fails the run (FAILED)', async () => {
    deps.lifecycle.activate.mockRejectedValueOnce(new Error('boom'));
    await worker().run();
    expect(deps.lifecycle.finish).toHaveBeenCalledWith(
      context,
      LiveRunStatus.FAILED,
      'FAILED',
      0,
      'FAILED',
    );
  });

  // A viewer must be told why: the reason is stored with the run, never just "FAILED".
  it.each([
    [new LiveRunFatalError('LIVE_RECORDED_TOO_LARGE'), 'LIVE_RECORDED_TOO_LARGE'],
    [new LiveRunFatalError('LIVE_SCAN_TOO_LARGE'), 'LIVE_RECORDED_TOO_LARGE'],
    [new LiveRunFatalError('LIVE_SCAN_REJECTED'), 'LIVE_MEDIA_REJECTED'],
    [new LiveScanRefusalError(LiveScanRefusalReason.REJECTED), 'LIVE_MEDIA_REJECTED'],
    [new LiveRunFatalError('LIVE_SCAN_UNSUPPORTED'), 'LIVE_MEDIA_UNUSABLE'],
  ])('a run ended by %s stores the reason %s', async (error, failureCode) => {
    source.poll.mockRejectedValue(error);
    await worker().run();
    expect(deps.lifecycle.finish).toHaveBeenCalledWith(
      context,
      LiveRunStatus.FAILED,
      'FAILED',
      0,
      failureCode,
    );
  });

  // Through run(), because the reason is mapped twice: when the poll ceiling throws it and when the run ends
  // (review RV2: LIVE_MEDIA_UNUSABLE was stored as plain FAILED).
  const runToEnd = async (elapsedMs: number): Promise<void> => {
    vi.useFakeTimers();
    try {
      const running = worker().run();
      await vi.advanceTimersByTimeAsync(elapsedMs);
      await running;
    } finally {
      vi.useRealTimers();
    }
  };
  const failedWith = (failureCode: string): unknown[] => [
    context,
    LiveRunStatus.FAILED,
    'FAILED',
    0,
    failureCode,
  ];

  it.each([
    [new Error('LIVE_RECORDED_UNREADABLE'), 'LIVE_MEDIA_UNUSABLE'],
    [new LiveScanRefusalError(LiveScanRefusalReason.UNSUPPORTED), 'LIVE_MEDIA_UNUSABLE'],
    [new LiveScanRefusalError(LiveScanRefusalReason.TOO_LARGE), 'LIVE_RECORDED_TOO_LARGE'],
    [new Error('LIVE_RECORDED_DOWNLOAD_FAILED'), 'LIVE_SOURCE_UNREACHABLE'],
    [new Error('UPSTREAM'), 'LIVE_SOURCE_UNREACHABLE'],
  ])('polls that keep failing with %s store the reason %s', async (error, failureCode) => {
    source.poll.mockRejectedValue(error);
    await runToEnd(WORKER_POLL_MS * WORKER_MAX_POLL_FAILURES);
    expect(source.poll).toHaveBeenCalledTimes(WORKER_MAX_POLL_FAILURES);
    expect(deps.lifecycle.finish).toHaveBeenCalledWith(...failedWith(failureCode));
  });

  it('a scanner gone for the whole ceiling stores LIVE_SCAN_UNAVAILABLE', async () => {
    source.poll.mockRejectedValue(new LiveScanRefusalError(LiveScanRefusalReason.UNAVAILABLE));
    await runToEnd(WORKER_SCAN_UNAVAILABLE_CEILING_MS + 2 * WORKER_POLL_MS);
    expect(deps.lifecycle.finish).toHaveBeenCalledWith(...failedWith('LIVE_SCAN_UNAVAILABLE'));
  });

  it.each(Object.values(LiveRunFailureCode))(
    'an error already carrying the reason %s keeps it',
    async (failureCode) => {
      source.poll.mockRejectedValue(new LiveRunFatalError(failureCode));
      await runToEnd(WORKER_POLL_MS);
      expect(deps.lifecycle.finish).toHaveBeenCalledWith(...failedWith(failureCode));
    },
  );

  it('a chunk that could not be transcribed is not billable work', async () => {
    source.poll.mockResolvedValueOnce({ chunks: [chunk], ended: false, latestSegmentFile: null });
    deps.transcripts.handleChunk.mockResolvedValueOnce({
      outcome: LiveChunkOutcome.GAP,
      line: null,
    });
    await worker().iterate();
    expect(deps.writer.recordWork).not.toHaveBeenCalled();
  });

  it('goes DELAYED after 20 s without a processed chunk and back to ACTIVE on the next one', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      const runner = worker();
      vi.setSystemTime(Date.now() + 21_000);
      await runner.iterate();
      expect(deps.lifecycle.setStatus).toHaveBeenCalledWith(
        context,
        LiveRunStatus.DELAYED,
        'DELAYED',
      );
      deps.writer.renew.mockResolvedValueOnce(LiveRunStatus.DELAYED);
      source.poll.mockResolvedValueOnce({ chunks: [chunk], ended: false, latestSegmentFile: null });
      deps.transcripts.handleChunk.mockResolvedValueOnce({
        outcome: LiveChunkOutcome.SILENCE,
        line: null,
      });
      await runner.iterate();
      expect(deps.lifecycle.setStatus).toHaveBeenLastCalledWith(
        context,
        LiveRunStatus.ACTIVE,
        'ANALYZING',
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it('tolerates transient poll failures but fails after the limit', async () => {
    source.poll.mockRejectedValue(new Error('UPSTREAM'));
    const runner = worker();
    for (let attempt = 0; attempt < 29; attempt += 1)
      await expect(runner.iterate()).resolves.toBe(false);
    await expect(runner.iterate()).rejects.toThrow('LIVE_SOURCE_UNREACHABLE');
  });

  // Independent review RV-L, item 4: a file-service restart or deploy must not end every HLS or recorded run.
  describe('the safety scan (owner order 2026-12-03)', () => {
    const unavailable = () => new LiveScanRefusalError(LiveScanRefusalReason.UNAVAILABLE);

    afterEach(() => vi.useRealTimers());

    it('an unavailable scanner is not a poll failure: a hundred of them in a row do not end the run', async () => {
      source.poll.mockRejectedValue(unavailable());
      const runner = worker();
      for (let attempt = 0; attempt < 100; attempt += 1) {
        await expect(runner.iterate()).resolves.toBe(false);
      }
    });

    it('and they do not use up the ordinary budget: 29 other failures after them still do not end the run', async () => {
      source.poll.mockRejectedValue(unavailable());
      const runner = worker();
      for (let attempt = 0; attempt < 40; attempt += 1) await runner.iterate();
      source.poll.mockRejectedValue(new Error('LIVE_UPSTREAM_FAILED'));
      for (let attempt = 0; attempt < 29; attempt += 1) {
        await expect(runner.iterate()).resolves.toBe(false);
      }
    });

    it('ends the run only after the scanner has been unavailable for the whole ceiling, in a row', async () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(1_000_000);
      source.poll.mockRejectedValue(unavailable());
      const runner = worker();
      await expect(runner.iterate()).resolves.toBe(false);
      vi.setSystemTime(1_000_000 + WORKER_SCAN_UNAVAILABLE_CEILING_MS - 1000);
      await expect(runner.iterate()).resolves.toBe(false);
      vi.setSystemTime(1_000_000 + WORKER_SCAN_UNAVAILABLE_CEILING_MS + 1000);
      await expect(runner.iterate()).rejects.toThrow('LIVE_SCAN_UNAVAILABLE');
    });

    it('a poll that works again restarts the ceiling', async () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(1_000_000);
      const runner = worker();
      source.poll.mockRejectedValue(unavailable());
      await runner.iterate();
      vi.setSystemTime(1_000_000 + WORKER_SCAN_UNAVAILABLE_CEILING_MS - 1000);
      source.poll.mockResolvedValue({ chunks: [], ended: false, latestSegmentFile: null });
      await runner.iterate();
      vi.setSystemTime(1_000_000 + 2 * WORKER_SCAN_UNAVAILABLE_CEILING_MS);
      source.poll.mockRejectedValue(unavailable());
      await expect(runner.iterate()).resolves.toBe(false);
    });

    it('an infected input ends the run at once, not after 30 polls', async () => {
      source.poll.mockRejectedValue(new LiveScanRefusalError(LiveScanRefusalReason.REJECTED));
      await expect(worker().iterate()).rejects.toThrow('LIVE_SCAN_REJECTED');
    });

    it('a failure the source says is permanent ends the run at once', async () => {
      source.poll.mockRejectedValue(new LiveRunFatalError('LIVE_RECORDED_TOO_LARGE'));
      await expect(worker().iterate()).rejects.toThrow('LIVE_RECORDED_TOO_LARGE');
    });

    it('a segment that is only unsupported or too large is an ordinary failed poll, not the end of the run', async () => {
      source.poll.mockRejectedValue(new LiveScanRefusalError(LiveScanRefusalReason.UNSUPPORTED));
      const runner = worker();
      for (let attempt = 0; attempt < 29; attempt += 1) {
        await expect(runner.iterate()).resolves.toBe(false);
      }
    });
  });

  it('stop() ends the loop at the next boundary', async () => {
    const runner = worker();
    runner.stop();
    await runner.run();
    expect(deps.writer.renew).not.toHaveBeenCalled();
    expect(runner.runId).toBe('run-1');
  });
});
