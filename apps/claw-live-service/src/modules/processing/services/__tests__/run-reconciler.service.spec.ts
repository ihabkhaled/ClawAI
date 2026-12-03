vi.mock('../../../../app/config/app.config', () => ({
  AppConfig: { get: () => ({ LIVE_WORKER_MAX_CONCURRENCY: 2, LIVE_ROLE: 'api' }) },
}));

import { LiveRunFailureCode } from '../../../../common/enums/live-run-failure-code.enum';
import { RunReconcilerService } from '../run-reconciler.service';

describe('RunReconcilerService', () => {
  const runs = {
    claimNext: vi.fn(),
    releaseLeases: vi.fn().mockResolvedValue(undefined),
    stopViewerless: vi.fn(),
  };
  const factory = { create: vi.fn() };
  const lifecycle = { abandon: vi.fn() };

  beforeEach(() => {
    vi.resetAllMocks();
    runs.releaseLeases.mockResolvedValue(undefined);
  });

  function worker(): { run: ReturnType<typeof vi.fn>; stop: ReturnType<typeof vi.fn> } {
    return { run: vi.fn(() => new Promise<void>(() => {})), stop: vi.fn() };
  }

  it('claims runs up to LIVE_WORKER_MAX_CONCURRENCY and starts a worker for each', async () => {
    const reconciler = new RunReconcilerService(
      runs as never,
      factory as never,
      lifecycle as never,
    );
    runs.claimNext
      .mockResolvedValueOnce({ id: 'a', generation: 1 })
      .mockResolvedValueOnce({ id: 'b', generation: 3 })
      .mockResolvedValueOnce({ id: 'c', generation: 1 });
    factory.create.mockImplementation(async () => worker());
    await reconciler.tick();
    expect(runs.claimNext).toHaveBeenCalledTimes(2);
    expect(factory.create).toHaveBeenCalledWith({ id: 'b', generation: 3 });
    expect(reconciler.activeWorkers).toBe(2);
    await reconciler.tick();
    expect(runs.claimNext).toHaveBeenCalledTimes(2);
  });

  it('stops when nothing is claimable, skips vanished runs, frees slots when workers end', async () => {
    const reconciler = new RunReconcilerService(
      runs as never,
      factory as never,
      lifecycle as never,
    );
    let finish: () => void = () => {};
    runs.claimNext
      .mockResolvedValueOnce({ id: 'gone', generation: 1 })
      .mockResolvedValueOnce({ id: 'a', generation: 1 })
      .mockResolvedValueOnce(null);
    factory.create.mockResolvedValueOnce(null).mockResolvedValueOnce({
      run: () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
      stop: vi.fn(),
    });
    await reconciler.tick();
    expect(reconciler.activeWorkers).toBe(1);
    finish();
    await new Promise((resolve) => setImmediate(resolve));
    expect(reconciler.activeWorkers).toBe(0);
  });

  it('skips an overlapping pass and survives a failing claim', async () => {
    const reconciler = new RunReconcilerService(
      runs as never,
      factory as never,
      lifecycle as never,
    );
    let release: (value: null) => void = () => {};
    runs.claimNext.mockReturnValueOnce(
      new Promise((resolve) => {
        release = resolve;
      }),
    );
    const first = reconciler.tick();
    await reconciler.tick();
    expect(runs.claimNext).toHaveBeenCalledTimes(1);
    release(null);
    await first;
    runs.claimNext.mockRejectedValueOnce(new Error('db'));
    await expect(reconciler.tick()).resolves.toBeUndefined();
  });

  it('stops workers and releases leases on shutdown', async () => {
    const reconciler = new RunReconcilerService(
      runs as never,
      factory as never,
      lifecycle as never,
    );
    const w = worker();
    runs.claimNext.mockResolvedValueOnce({ id: 'a', generation: 1 }).mockResolvedValueOnce(null);
    factory.create.mockResolvedValueOnce(w);
    reconciler.onModuleInit();
    await reconciler.tick();
    await reconciler.onModuleDestroy();
    expect(w.stop).toHaveBeenCalled();
    expect(runs.releaseLeases).toHaveBeenCalledWith(expect.stringMatching(/:\d+:/u));
  });

  it('ends a run no worker can be built for as FAILED and goes on with the next one', async () => {
    const reconciler = new RunReconcilerService(
      runs as never,
      factory as never,
      lifecycle as never,
    );
    runs.claimNext
      .mockResolvedValueOnce({ id: 'broken', generation: 2 })
      .mockResolvedValueOnce({ id: 'a', generation: 1 })
      .mockResolvedValueOnce(null);
    factory.create
      .mockRejectedValueOnce(new Error('LIVE_SERVER_PULL_UNSUPPORTED https://secret.example/t=1'))
      .mockResolvedValueOnce(worker());
    await reconciler.tick();
    expect(lifecycle.abandon).toHaveBeenCalledWith(
      { id: 'broken', generation: 2 },
      LiveRunFailureCode.FAILED,
    );
    expect(reconciler.activeWorkers).toBe(1);
  });

  it('keeps a known reason, and ends a run the factory has no worker for', async () => {
    const reconciler = new RunReconcilerService(
      runs as never,
      factory as never,
      lifecycle as never,
    );
    runs.claimNext
      .mockResolvedValueOnce({ id: 'scan', generation: 1 })
      .mockResolvedValueOnce({ id: 'player-only', generation: 7 })
      .mockResolvedValueOnce(null);
    factory.create
      .mockRejectedValueOnce(new Error('LIVE_SCAN_REJECTED'))
      .mockResolvedValueOnce(null);
    await reconciler.tick();
    expect(lifecycle.abandon.mock.calls).toEqual([
      [{ id: 'scan', generation: 1 }, LiveRunFailureCode.MEDIA_REJECTED],
      [{ id: 'player-only', generation: 7 }, LiveRunFailureCode.FAILED],
    ]);
  });

  it('survives an end that cannot be written: the lease expires and the run is claimed again', async () => {
    const reconciler = new RunReconcilerService(
      runs as never,
      factory as never,
      lifecycle as never,
    );
    runs.claimNext
      .mockResolvedValueOnce({ id: 'broken', generation: 1 })
      .mockResolvedValueOnce({ id: 'a', generation: 1 })
      .mockResolvedValueOnce(null);
    factory.create.mockRejectedValueOnce(new Error('boom')).mockResolvedValueOnce(worker());
    lifecycle.abandon.mockRejectedValueOnce(new Error('db'));
    await reconciler.tick();
    expect(reconciler.activeWorkers).toBe(1);
  });

  it('stops runs that no viewer session holds, on each pass', async () => {
    const reconciler = new RunReconcilerService(
      runs as never,
      factory as never,
      lifecycle as never,
    );
    runs.claimNext.mockResolvedValue(null);
    await reconciler.tick();
    expect(runs.stopViewerless).toHaveBeenCalledWith(expect.any(Date));
    const cutoff = runs.stopViewerless.mock.calls[0]?.[0] as Date;
    expect(Date.now() - cutoff.getTime()).toBeGreaterThanOrEqual(60_000);
    runs.stopViewerless.mockRejectedValueOnce(new Error('db'));
    await reconciler.tick();
    expect(runs.claimNext).toHaveBeenCalledTimes(2);
  });
});
