import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { FILE_STATUS_MAX_WAIT_MS } from '@/constants/file-card.constants';
import { watchFileGeneration } from '@/utilities/file-watch.utility';

const { getById, connectSse } = vi.hoisted(() => ({ getById: vi.fn(), connectSse: vi.fn() }));
vi.mock('@/repositories/file-generation/file-generation.repository', () => ({
  fileGenerationRepository: { getById },
}));
vi.mock('@/utilities/sse.utility', () => ({ connectSse }));
// The real logger sends its lines later on a timer of its own, which would be counted as a leak here.
vi.mock('@/utilities/logger.utility', () => ({ logger: { warn: vi.fn() } }));

const job = (status: string) => ({ id: 'g1', status });
const handlers = () => ({ onGeneration: vi.fn(), onEvent: vi.fn(), onProblem: vi.fn() });
const close = vi.fn();

describe('watchFileGeneration', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    connectSse.mockReturnValue({ close });
  });
  afterEach(() => vi.useRealTimers());

  it('opens no stream for a finished job', async () => {
    getById.mockResolvedValue(job('COMPLETED'));
    const h = handlers();

    watchFileGeneration('g1', h);
    await vi.advanceTimersByTimeAsync(0);

    expect(h.onGeneration).toHaveBeenCalledWith(job('COMPLETED'));
    expect(connectSse).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('gives up on a job stuck in the queue instead of polling forever', async () => {
    getById.mockResolvedValue(job('QUEUED'));
    connectSse.mockImplementation((_url, callbacks: { onError: () => void }) => {
      queueMicrotask(callbacks.onError);
      return { close };
    });
    const h = handlers();

    watchFileGeneration('g1', h);
    await vi.advanceTimersByTimeAsync(FILE_STATUS_MAX_WAIT_MS + 1000);

    expect(h.onProblem).toHaveBeenCalledExactlyOnceWith('stalled');
    const calls = getById.mock.calls.length;
    expect(calls).toBeLessThan(120);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(getById).toHaveBeenCalledTimes(calls);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('stops after repeated failed reads', async () => {
    getById.mockRejectedValue(new Error('offline'));
    const h = handlers();

    watchFileGeneration('g1', h);
    await vi.advanceTimersByTimeAsync(120_000);

    expect(h.onProblem).toHaveBeenCalledExactlyOnceWith('stalled');
    expect(getById.mock.calls.length).toBeLessThanOrEqual(6);
  });

  it('says a removed record is unavailable', async () => {
    getById.mockRejectedValue({ status: 404 });
    const h = handlers();

    watchFileGeneration('g1', h);
    await vi.advanceTimersByTimeAsync(10_000);

    expect(h.onProblem).toHaveBeenCalledExactlyOnceWith('unavailable');
  });

  it('schedules nothing for a read that lands after unmount', async () => {
    let answer: (value: unknown) => void = () => undefined;
    getById.mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    const h = handlers();

    const stop = watchFileGeneration('g1', h);
    stop();
    answer(job('QUEUED'));
    await vi.advanceTimersByTimeAsync(10_000);

    expect(h.onGeneration).not.toHaveBeenCalled();
    expect(connectSse).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('ignores junk and heartbeats, and ends on a terminal event', async () => {
    getById.mockResolvedValue(job('CONVERTING'));
    let send: (data: string) => void = () => undefined;
    connectSse.mockImplementation((_url, callbacks: { onMessage: (data: string) => void }) => {
      send = callbacks.onMessage;
      return { close };
    });
    const h = handlers();

    watchFileGeneration('g1', h);
    await vi.advanceTimersByTimeAsync(0);
    send('not json');
    send('{"type":"HEARTBEAT"}');
    expect(h.onEvent).not.toHaveBeenCalled();
    send('{"generationId":"g1","status":"FAILED"}');
    await vi.advanceTimersByTimeAsync(0);

    expect(h.onEvent).toHaveBeenCalledOnce();
    expect(close).toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });
});
