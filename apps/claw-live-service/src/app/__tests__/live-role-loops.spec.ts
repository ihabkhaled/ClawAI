import { LiveRole } from '../../common/enums/live-role.enum';
import { ORPHAN_SWEEP_INTERVAL_MS } from '../../modules/deletion/constants/deletion.constants';
import { AccountDeletionConsumer } from '../../modules/deletion/consumers/account-deletion.consumer';
import { OrphanRunSweeperService } from '../../modules/deletion/services/orphan-run-sweeper.service';
import { RECONCILE_INTERVAL_MS } from '../../modules/processing/constants/processing.constants';
import { RunReconcilerService } from '../../modules/processing/services/run-reconciler.service';
import { LIVE_REAPER_INTERVAL_MS } from '../../modules/sessions/constants/live-session.constants';
import { LiveSessionReaperManager } from '../../modules/sessions/managers/live-session-reaper.manager';
import { AppConfig } from '../config/app.config';

const TICKS = 3;

/** The loops Live starts at boot, by LIVE_ROLE: `api` and `all` run them exactly as before the role existed. */
describe.each([
  [LiveRole.API, true],
  [LiveRole.ALL, true],
  [LiveRole.HIGHLIGHT_WORKER, false],
])('Live background work under LIVE_ROLE=%s', (role, runsLiveLoops) => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(AppConfig, 'get').mockReturnValue({
      LIVE_ROLE: role,
      LIVE_WORKER_MAX_CONCURRENCY: 2,
    } as never);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it(`the run reconciler ${runsLiveLoops ? 'polls for runs every 2 s' : 'never claims a run'}`, async () => {
    const claimNext = vi.fn().mockResolvedValue(null);
    const runs = {
      claimNext,
      releaseLeases: vi.fn().mockResolvedValue(undefined),
      stopViewerless: vi.fn().mockResolvedValue(0),
    };
    const reconciler = new RunReconcilerService(
      runs as never,
      { create: vi.fn() } as never,
      { abandon: vi.fn() } as never,
    );

    reconciler.onModuleInit();
    await vi.advanceTimersByTimeAsync(RECONCILE_INTERVAL_MS * TICKS);
    await reconciler.onModuleDestroy();

    expect(claimNext).toHaveBeenCalledTimes(runsLiveLoops ? TICKS : 0);
  });

  it(`the session reaper ${runsLiveLoops ? 'sweeps every 5 s' : 'never sweeps'}`, async () => {
    const sessions = { findStale: vi.fn().mockResolvedValue([]) };
    const redis = { set: vi.fn().mockResolvedValue('OK'), eval: vi.fn().mockResolvedValue(1) };
    const manager = new LiveSessionReaperManager(sessions as never, {} as never, redis as never);

    manager.onModuleInit();
    await vi.advanceTimersByTimeAsync(LIVE_REAPER_INTERVAL_MS * TICKS);
    manager.onModuleDestroy();

    expect(sessions.findStale).toHaveBeenCalledTimes(runsLiveLoops ? TICKS : 0);
  });

  it(`the orphan-run sweeper ${runsLiveLoops ? 'sweeps every 5 min' : 'never sweeps'}`, async () => {
    const deletion = { sweepOrphanRuns: vi.fn().mockResolvedValue(0) };
    const redis = { set: vi.fn().mockResolvedValue('OK'), eval: vi.fn().mockResolvedValue(1) };
    const sweeper = new OrphanRunSweeperService(deletion as never, redis as never);

    sweeper.onModuleInit();
    await vi.advanceTimersByTimeAsync(ORPHAN_SWEEP_INTERVAL_MS * TICKS);
    sweeper.onModuleDestroy();

    expect(deletion.sweepOrphanRuns).toHaveBeenCalledTimes(runsLiveLoops ? TICKS : 0);
  });

  it(`the user.deleted consumer ${runsLiveLoops ? 'subscribes once' : 'does not subscribe'}`, async () => {
    const subscribe = vi.fn();
    const consumer = new AccountDeletionConsumer({ subscribe } as never, {} as never);

    await consumer.onModuleInit();

    expect(subscribe).toHaveBeenCalledTimes(runsLiveLoops ? 1 : 0);
    if (runsLiveLoops) expect(subscribe.mock.calls[0]![0]).toBe('user.deleted');
  });
});
