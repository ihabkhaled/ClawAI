import type { ResearchJob } from '../../../generated/prisma/client';
import { DeepAllowanceUnavailableError } from '../errors/deep-allowance-unavailable.error';
import { DeepJobSettlementLoopService } from '../services/deep-job-settlement-loop.service';
import { type AdmissionRig, makeAdmission } from './deep-admission-harness';

const stale = (id: string, requestKey: string | null): ResearchJob =>
  ({ id, userId: 'u1', requestKey }) as ResearchJob;

describe('the settlement sweep', () => {
  let t: AdmissionRig;

  beforeEach(() => {
    t = makeAdmission();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('removes a start without a key and still releases the keyed ones after it', async () => {
    vi.spyOn(t.store, 'claimStalePending').mockResolvedValue([stale('a', null), stale('b', 'k-b')]);
    const discard = vi.spyOn(t.store, 'discardPending').mockResolvedValue(true);

    await expect(t.loop.releaseStarts()).resolves.toBe(1);

    expect(t.allowance.settle).toHaveBeenCalledTimes(1);
    expect(discard).toHaveBeenCalledWith('b');
  });

  it('keeps the row and stops the round when auth-service is unreachable, saying nothing loud', async () => {
    vi.spyOn(t.store, 'claimStalePending').mockResolvedValue([
      stale('a', 'k-a'),
      stale('b', 'k-b'),
    ]);
    const discard = vi.spyOn(t.store, 'discardPending');
    t.allowance.settle.mockRejectedValueOnce(new DeepAllowanceUnavailableError('no answer'));

    await expect(t.loop.releaseStarts()).resolves.toBe(0);

    expect(t.allowance.settle).toHaveBeenCalledTimes(1);
    expect(discard).not.toHaveBeenCalled();
  });

  it('keeps the row and stops the round on any other failure, which is logged', async () => {
    vi.spyOn(t.store, 'claimStalePending').mockResolvedValue([
      stale('a', 'k-a'),
      stale('b', 'k-b'),
    ]);
    const discard = vi.spyOn(t.store, 'discardPending');
    t.allowance.settle.mockRejectedValueOnce(new Error('boom'));
    const warn = vi.spyOn(
      (t.loop as unknown as { logger: { warn: (m: string) => void } }).logger,
      'warn',
    );

    await expect(t.loop.releaseStarts()).resolves.toBe(0);

    expect(discard).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('stale release failed job=a'));
  });

  it('runs a round on the timer, goes on after a failed round, and stops when the module is destroyed', async () => {
    vi.useFakeTimers();
    const seconds = t.limits.current().settlementRetrySeconds;
    const round = vi
      .spyOn(t.loop, 'runOnce')
      .mockRejectedValueOnce(new Error('db down'))
      .mockResolvedValue({ settled: 0, released: 0 });

    t.loop.onApplicationBootstrap();
    await vi.advanceTimersByTimeAsync(seconds * 1000);
    expect(round).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(seconds * 1000);
    expect(round).toHaveBeenCalledTimes(2);

    t.loop.onModuleDestroy();
    await vi.advanceTimersByTimeAsync(seconds * 5000);
    expect(round).toHaveBeenCalledTimes(2);
  });

  it('does not start the sweep in a worker-only container', async () => {
    vi.useFakeTimers();
    vi.stubEnv('RESEARCH_ROLE', 'worker');
    const round = vi.spyOn(t.loop, 'runOnce');

    t.loop.onApplicationBootstrap();
    await vi.advanceTimersByTimeAsync(t.limits.current().settlementRetrySeconds * 5000);

    expect(round).not.toHaveBeenCalled();
    vi.unstubAllEnvs();
  });

  it('shows the age of the oldest owed job as a gauge, and 0 when nothing is owed', async () => {
    let section = (): string => '';
    const loop = new DeepJobSettlementLoopService(
      t.store as never,
      t.settlement,
      t.allowance as never,
      t.limits,
      { registerSection: (render: () => string) => (section = render) } as never,
    );
    loop.onApplicationBootstrap();
    loop.onModuleDestroy();
    expect(section()).toContain('claw_research_deep_oldest_unsettled_age_seconds 0');

    vi.spyOn(t.store, 'oldestUnsettledSince').mockResolvedValue(new Date(Date.now() - 90_000));
    await loop.runOnce();

    expect(loop.oldestOwedSeconds()).toBeGreaterThanOrEqual(90);
    expect(section()).toContain('# TYPE claw_research_deep_oldest_unsettled_age_seconds gauge');
  });
});
