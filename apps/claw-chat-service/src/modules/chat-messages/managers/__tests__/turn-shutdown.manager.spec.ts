import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { TURN_SHUTDOWN_GRACE_MS } from '../../constants/turn-shutdown.constants';
import { TurnShutdownManager } from '../turn-shutdown.manager';

/** What a restart does to the answers being written, before the connections close. */
describe('TurnShutdownManager', () => {
  const stopConsuming = vi.fn(async () => {});
  let manager: TurnShutdownManager;

  /** A turn that holds its lease and is answering. */
  const answering = (id: string) => {
    const turn = manager.enter(id, 'thread-1');
    turn.releaseRun = vi.fn(async () => {});
    return turn;
  };

  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    manager = new TurnShutdownManager({ stopConsuming } as never);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('takes no new delivery from the moment it is told to stop', async () => {
    expect(manager.isStopping).toBe(false);

    await manager.onModuleDestroy();

    expect(manager.isStopping).toBe(true);
    expect(stopConsuming).toHaveBeenCalledTimes(1);
  });

  it('ends at once when nothing is being answered', async () => {
    await manager.onModuleDestroy();

    expect(vi.getTimerCount()).toBe(0);
  });

  it('lets a turn that ends within the grace time finish, and hands nothing back', async () => {
    const turn = answering('m1');
    let ended = false;
    const stopping = manager.onModuleDestroy().then(() => {
      ended = true;
    });

    await vi.advanceTimersByTimeAsync(TURN_SHUTDOWN_GRACE_MS - 1_000);
    expect(ended).toBe(false);
    manager.leave(turn);
    await stopping;

    expect(turn.abandoned).toBe(false);
    expect(turn.releaseRun).not.toHaveBeenCalled();
  });

  it('hands back, after the grace time, a turn that has not ended: lease freed, nothing more started', async () => {
    const generating = answering('m1');
    generating.generationStarted = true;
    const routing = answering('m2');
    const stopping = manager.onModuleDestroy();

    await vi.advanceTimersByTimeAsync(TURN_SHUTDOWN_GRACE_MS);
    await stopping;

    for (const turn of [generating, routing]) {
      expect(turn.abandoned).toBe(true);
      expect(turn.releaseRun).toHaveBeenCalledTimes(1);
    }
  });

  it('does not wait for a delivery that is only waiting for another replica to end its run', async () => {
    const waiting = manager.enter('m1', 'thread-1');
    waiting.waiting = true;

    await manager.onModuleDestroy();

    expect(waiting.abandoned).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('still closes when the broker cannot stop its consumers', async () => {
    stopConsuming.mockRejectedValueOnce(new Error('channel closed'));

    await expect(manager.onModuleDestroy()).resolves.toBeUndefined();
    expect(manager.isStopping).toBe(true);
  });

  it('works without a broker (hand-built specs)', async () => {
    await expect(new TurnShutdownManager().onModuleDestroy()).resolves.toBeUndefined();
  });
});
