import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const getWatchdogFindingsCollectionMock = vi.fn();

vi.mock('../../../shared/mongo-client', () => ({
  getWatchdogFindingsCollection: getWatchdogFindingsCollectionMock,
}));

describe('WatchdogFindingsWatcher', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    getWatchdogFindingsCollectionMock.mockReset();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('falls back to polling when the change stream cannot be created, and still delivers a qualifying finding', async () => {
    const finding = {
      id: 'finding-1',
      domain: 'log',
      source: 'x',
      recommendedAction: 'alert' as const,
      confidence: 0.9,
      summary: 'test',
      detectedAt: new Date('2026-12-01T00:00:00.000Z'),
      evidence: {},
    };
    const toArrayMock = vi.fn().mockResolvedValue([finding]);
    const findChain = {
      sort: vi.fn().mockReturnThis(),
      limit: vi.fn().mockReturnThis(),
      toArray: toArrayMock,
    };
    getWatchdogFindingsCollectionMock.mockResolvedValue({
      watch: vi.fn(() => {
        throw new Error('change streams require a replica set');
      }),
      find: vi.fn(() => findChain),
    });

    const { WatchdogFindingsWatcher } = await import('../watchdog-findings-watcher');
    const handler = vi.fn().mockResolvedValue(undefined);
    const watcher = new WatchdogFindingsWatcher(handler);

    await watcher.start();
    await vi.advanceTimersByTimeAsync(5_000);

    expect(handler).toHaveBeenCalledWith(finding);
    await watcher.stop();
  });

  it('never lets a handler failure escape — it is caught and logged, not rethrown', async () => {
    const finding = {
      id: 'finding-1',
      domain: 'log',
      source: 'x',
      recommendedAction: 'alert' as const,
      confidence: 0.9,
      summary: 'test',
      detectedAt: new Date('2026-12-01T00:00:00.000Z'),
      evidence: {},
    };
    const findChain = {
      sort: vi.fn().mockReturnThis(),
      limit: vi.fn().mockReturnThis(),
      toArray: vi.fn().mockResolvedValue([finding]),
    };
    getWatchdogFindingsCollectionMock.mockResolvedValue({
      watch: vi.fn(() => {
        throw new Error('no replica set');
      }),
      find: vi.fn(() => findChain),
    });

    const { WatchdogFindingsWatcher } = await import('../watchdog-findings-watcher');
    const handler = vi.fn().mockRejectedValue(new Error('handler blew up'));
    const watcher = new WatchdogFindingsWatcher(handler);

    await watcher.start();
    await vi.advanceTimersByTimeAsync(5_000);

    expect(handler).toHaveBeenCalledWith(finding);
    await watcher.stop();
  });
});
