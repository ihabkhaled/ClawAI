import { VideoShotKind, VideoShotStatus } from '../../../../generated/prisma';
import type { FilmShotOutcome, FilmShotRequest } from '../../types/video-ports.types';
import { VideoProjectShotBooker } from '../video-project-shot-booker.manager';
import { VideoProjectShotsManager } from '../video-project-shots.manager';
import { filmedRow, FIXED_NOW, inMemoryStore, runContext } from './support/in-memory-shot-store';

const STORED: FilmShotOutcome = {
  kind: 'STORED',
  fileId: 'file-1',
  bytes: 5_000,
  ms: 5_000,
  sourceHeight: 720,
  vendorMicroUsd: null,
};

function build(
  initial = [filmedRow()],
  outcomes: FilmShotOutcome[] = [STORED],
  quote: { ok: boolean; priceMicroUsd: number } = { ok: true, priceMicroUsd: 100_000 },
  options: { judge?: unknown; drawnOk?: boolean } = {},
) {
  const memory = inMemoryStore(initial);
  const queue = [...outcomes];
  const runner = {
    filmShot: vi.fn(async (_request: FilmShotRequest) => queue.shift() ?? STORED),
    settle: vi.fn(async () => undefined),
    release: vi.fn(async () => undefined),
  };
  const money = { quote: vi.fn(async () => quote), account: vi.fn(), refundHolds: vi.fn() };
  const compose = {
    run: vi.fn(async () =>
      options.drawnOk === false
        ? { ok: false, errorCode: 'X', stopped: false }
        : { ok: true, fileId: 'drawn-1', bytes: 100 },
    ),
  };
  const booker = new VideoProjectShotBooker(memory.store as never, runner as never);
  const manager = new VideoProjectShotsManager(
    memory.store as never,
    runner as never,
    compose as never,
    money as never,
    () => FIXED_NOW,
    booker,
    options.judge as never,
  );
  return { ...memory, runner, money, compose, manager };
}

describe('VideoProjectShotsManager', () => {
  it('films a pending shot, stores it and settles its hold once under its own stable key', async () => {
    const { manager, rows, runner } = build();
    expect(await manager.run(runContext(rows))).toBe('DONE');
    expect(rows[0]?.status).toBe(VideoShotStatus.SETTLED);
    expect(runner.filmShot).toHaveBeenCalledTimes(1);
    expect(runner.filmShot).toHaveBeenCalledWith(
      expect.objectContaining({ requestId: 'row-1:0:0', resumeOperationId: null, heldSince: null }),
    );
    expect(runner.settle).toHaveBeenCalledTimes(1);
    expect(runner.settle).toHaveBeenCalledWith({
      requestId: 'row-1:0:0',
      reservationId: null,
      seconds: 5,
    });
  });

  it('goes to the next vendor at once when a vendor refuses, without repeating on the refuser', async () => {
    const { manager, rows, runner, store, money } = build(
      [filmedRow()],
      [{ kind: 'REFUSED', reason: 'VIDEO_CONTENT_REJECTED' }, STORED],
    );
    await manager.run(runContext(rows));
    expect(store.remake).not.toHaveBeenCalled();
    expect(money.quote).toHaveBeenCalledTimes(1);
    expect(rows[0]).toMatchObject({ rung: 1, status: VideoShotStatus.SETTLED });
    expect(runner.filmShot).toHaveBeenCalledTimes(2);
  });

  it('stops at a monthly plan limit: no other vendor, no other scene, no drawn replacement', async () => {
    const { manager, rows, runner, store, compose } = build(
      [filmedRow(), filmedRow({ id: 'row-2', sceneId: 's2' })],
      [{ kind: 'REFUSED', reason: 'PROVIDER_COST_BUDGET_EXCEEDED' }],
    );
    const ctx = runContext(rows);
    const single = { ...ctx, settings: { ...ctx.settings, parallelShots: 1 } };

    await manager.run(single as never);

    expect(runner.filmShot).toHaveBeenCalledTimes(1);
    expect(store.nextRung).not.toHaveBeenCalled();
    expect(compose.run).not.toHaveBeenCalled();
    expect(rows[0]).toMatchObject({ errorCode: 'PROVIDER_COST_BUDGET_EXCEEDED' });
  });

  it('draws the scene instead when the next vendor would cost more than the quoted line', async () => {
    const { manager, rows, store, compose } = build(
      [filmedRow()],
      [{ kind: 'REFUSED', reason: 'VIDEO_CONTENT_REJECTED' }],
      { ok: true, priceMicroUsd: 100_001 },
    );
    await manager.run(runContext(rows));
    expect(store.nextRung).not.toHaveBeenCalled();
    expect(store.createDrawnFallback).toHaveBeenCalledTimes(1);
    expect(compose.run).toHaveBeenCalledTimes(1);
    expect(rows[0]?.status).toBe(VideoShotStatus.SKIPPED);
    const drawn = rows.find((row) => row.kind === VideoShotKind.DRAWN);
    expect(drawn?.status).toBe(VideoShotStatus.SETTLED);
  });

  it('draws the scene instead when the vendor ladder is used up (unpriced next vendor)', async () => {
    const { manager, rows, store } = build(
      [filmedRow()],
      [{ kind: 'REFUSED', reason: 'VIDEO_CONTENT_REJECTED' }],
      { ok: false, priceMicroUsd: 0 },
    );
    await manager.run(runContext(rows));
    expect(store.nextRung).not.toHaveBeenCalled();
    expect(store.createDrawnFallback).toHaveBeenCalledTimes(1);
  });

  it('repeats a failed shot once on the platform (remake), then moves to the next vendor', async () => {
    const failed: FilmShotOutcome = { kind: 'FAILED', reason: 'X', vendorMayHaveBilled: false };
    const { manager, rows, store, runner } = build([filmedRow()], [failed, failed, STORED]);
    await manager.run(runContext(rows));
    expect(store.remake).toHaveBeenCalledTimes(2);
    expect(runner.filmShot).toHaveBeenCalledTimes(3);
    const requestIds = runner.filmShot.mock.calls.map(([request]) => request.requestId);
    expect(requestIds).toEqual(['row-1:0:0', 'row-1:0:1', 'row-1:1:0']);
    expect(rows[0]).toMatchObject({ rung: 1, status: VideoShotStatus.SETTLED });
  });

  it('books the lost vendor bill to the platform when a failed try may have been billed', async () => {
    const { manager, rows, platformCosts } = build(
      [filmedRow()],
      [{ kind: 'FAILED', reason: 'X', vendorMayHaveBilled: true }, STORED],
    );
    await manager.run(runContext(rows));
    expect(platformCosts).toEqual([100_000]);
  });

  it('never buys a stored clip again after a restart: it only closes the row and settles', async () => {
    const stored = filmedRow({ status: VideoShotStatus.STORED, outputFileId: 'file-1' });
    const { manager, rows, runner } = build([stored]);
    await manager.run(runContext(rows));
    expect(runner.filmShot).not.toHaveBeenCalled();
    expect(runner.settle).toHaveBeenCalledTimes(1);
    expect(rows[0]?.status).toBe(VideoShotStatus.SETTLED);
  });

  it('resumes a running shot from its saved vendor job id with the time its hold began', async () => {
    const calledAt = new Date(FIXED_NOW.getTime() - 120_000);
    const running = filmedRow({
      status: VideoShotStatus.RUNNING,
      providerOperationId: 'op-9',
      holdReservationId: 'res-1',
      vendorCalledAt: calledAt,
    });
    const { manager, rows, runner } = build([running]);
    await manager.run(runContext(rows));
    expect(runner.filmShot).toHaveBeenCalledWith(
      expect.objectContaining({ resumeOperationId: 'op-9', heldSince: calledAt.getTime() }),
    );
  });

  it('fails a running shot whose vendor job id was never saved, and never calls the vendor blindly', async () => {
    const running = filmedRow({ status: VideoShotStatus.RUNNING, vendorCalledAt: FIXED_NOW });
    const { manager, rows, runner, platformCosts } = build([running], [STORED]);
    await manager.run(runContext(rows));
    expect(platformCosts).toEqual([100_000]);
    // The one new try is a fresh, separate request id (a remake), never a repeat of the lost one.
    expect(runner.filmShot).toHaveBeenCalledTimes(1);
    expect(runner.filmShot).toHaveBeenCalledWith(
      expect.objectContaining({ requestId: 'row-1:0:1' }),
    );
  });

  it('starts nothing once the user stopped', async () => {
    const { manager, rows, runner } = build();
    expect(await manager.run(runContext(rows, { stopFromCall: 1 }))).toBe('STOP');
    expect(runner.filmShot).not.toHaveBeenCalled();
  });

  it('ends honestly when the only vendor left is dearer: Lite failing at 720p draws the scene, never hangs', async () => {
    const failed: FilmShotOutcome = { kind: 'FAILED', reason: 'X', vendorMayHaveBilled: false };
    const { manager, rows, runner, store, compose, money } = build(
      [filmedRow({ height: 720 })],
      [failed, failed],
      { ok: true, priceMicroUsd: 100_001 },
    );
    expect(await manager.run(runContext(rows))).toBe('DONE');
    // One try and the platform's one repeat, then no dearer vendor: the scene is drawn.
    expect(runner.filmShot).toHaveBeenCalledTimes(2);
    expect(money.quote).toHaveBeenCalled();
    expect(store.nextRung).not.toHaveBeenCalled();
    expect(compose.run).toHaveBeenCalledTimes(1);
    expect(rows.find((row) => row.kind === VideoShotKind.DRAWN)?.status).toBe(
      VideoShotStatus.SETTLED,
    );
    expect(rows[0]?.status).toBe(VideoShotStatus.SKIPPED);
  });

  it('gives the scene up, and stops asking, when even the drawn version cannot be made', async () => {
    const { manager, rows, compose, runner } = build(
      [filmedRow()],
      [{ kind: 'REFUSED', reason: 'VIDEO_CONTENT_REJECTED' }],
      { ok: true, priceMicroUsd: 100_001 },
      { drawnOk: false },
    );
    expect(await manager.run(runContext(rows))).toBe('DONE');
    expect(runner.filmShot).toHaveBeenCalledTimes(1);
    expect(compose.run).toHaveBeenCalledTimes(1);
    expect(rows.find((row) => row.kind === VideoShotKind.DRAWN)?.status).toBe(
      VideoShotStatus.FAILED,
    );
    // No clip for this scene: the join says so (SCENE_UNAVAILABLE), the user pays for nothing unfinished.
    expect(rows[0]?.status).toBe(VideoShotStatus.SKIPPED);
  });
});

describe('VideoProjectShotsManager, the quality check', () => {
  const judged = (verdict: unknown) => ({ judge: vi.fn(async () => verdict) });
  const withJudge = (
    rows: ReturnType<typeof filmedRow>[],
    verdict: unknown,
    outcomes: FilmShotOutcome[] = [STORED],
  ) => {
    const judge = judged(verdict);
    const parts = build(rows, outcomes, { ok: true, priceMicroUsd: 100_000 }, { judge });
    const ctx = runContext(parts.rows);
    return {
      ...parts,
      judge: judge.judge,
      ctx: { ...ctx, settings: { ...ctx.settings, checkEnabled: true, checkPassScore: 60 } },
    };
  };

  it('sends a bad first try back: the hold is released, the platform books the clip, and it is repeated once', async () => {
    const { manager, rows, ctx, runner, platformCosts, judge } = withJudge(
      [filmedRow()],
      { kind: 'FAIL', costMicroUsd: 0 },
      [STORED, STORED],
    );
    await manager.run(ctx);
    expect(judge).toHaveBeenCalledTimes(1);
    expect(runner.release).toHaveBeenCalledTimes(1);
    expect(platformCosts).toContain(100_000);
    expect(runner.filmShot).toHaveBeenCalledTimes(2);
    // The repeat is a second try: it is never judged again, so a scene is repeated at most once.
    expect(rows[0]).toMatchObject({ remakes: 1, status: VideoShotStatus.SETTLED });
    expect(runner.settle).toHaveBeenCalledTimes(1);
  });

  it('delivers a clip that passes, and one the judge could not look at', async () => {
    for (const verdict of [{ kind: 'PASS', costMicroUsd: 0 }, { kind: 'SKIPPED' }]) {
      const { manager, rows, ctx, runner } = withJudge([filmedRow()], verdict);
      await manager.run(ctx);
      expect(rows[0]?.status).toBe(VideoShotStatus.SETTLED);
      expect(runner.release).not.toHaveBeenCalled();
      expect(runner.filmShot).toHaveBeenCalledTimes(1);
    }
  });

  it('does not look at all while the check is off (it only checks that the file exists)', async () => {
    const judge = judged({ kind: 'FAIL', costMicroUsd: 0 });
    const { manager, rows } = build(
      [filmedRow()],
      [STORED],
      { ok: true, priceMicroUsd: 100_000 },
      { judge },
    );
    await manager.run(runContext(rows));
    expect(judge.judge).not.toHaveBeenCalled();
    expect(rows[0]?.status).toBe(VideoShotStatus.SETTLED);
  });
});
