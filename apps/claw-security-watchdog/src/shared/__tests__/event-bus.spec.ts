import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { WatchdogEvent } from '../event-bus.js';

const insertOneMock = vi.fn();
const getWatchdogEventsCollectionMock = vi.fn(async () => ({ insertOne: insertOneMock }));

vi.mock('../mongo-client.js', () => ({
  getWatchdogEventsCollection: getWatchdogEventsCollectionMock,
}));

function makeEvent(overrides: Partial<WatchdogEvent> = {}): WatchdogEvent {
  return {
    id: 'evt-1',
    domain: 'nginx',
    severity: 'suspicious',
    source: 'nginx-access-log',
    detectedAt: '2026-12-05T00:00:00.000Z',
    summary: 'repeated 401s from one IP',
    rawEvidence: { count: 42 },
    ...overrides,
  };
}

describe('event-bus', () => {
  beforeEach(() => {
    vi.resetModules();
    insertOneMock.mockReset();
    getWatchdogEventsCollectionMock.mockReset();
    getWatchdogEventsCollectionMock.mockImplementation(async () => ({ insertOne: insertOneMock }));
  });

  it('never throws synchronously, even when Mongo is unreachable', async () => {
    // Reject only the first attempt (not every attempt, forever): a persistent rejection would
    // leave this test's background retry loop (shared/event-bus.ts's RETRY_DELAY_MS backoff)
    // still running real timers after this test returns, bleeding extra `insertOneMock` calls
    // into whichever later test happens to be running when the next retry fires.
    getWatchdogEventsCollectionMock.mockRejectedValueOnce(new Error('mongo is down'));
    const { emitWatchdogEvent } = await import('../event-bus.js');
    const event = makeEvent();

    expect(() => emitWatchdogEvent(event)).not.toThrow();

    await vi.waitFor(
      () => {
        expect(insertOneMock).toHaveBeenCalledWith(event);
      },
      { timeout: 10_000, interval: 100 },
    );
  });

  it('persists the event to the watchdog_events collection once Mongo is reachable', async () => {
    insertOneMock.mockResolvedValueOnce(undefined);
    const { emitWatchdogEvent } = await import('../event-bus.js');
    const event = makeEvent();

    emitWatchdogEvent(event);

    await vi.waitFor(() => {
      expect(insertOneMock).toHaveBeenCalledWith(event);
    });
  });

  it('retries a failed persist attempt instead of dropping the event', async () => {
    insertOneMock
      .mockRejectedValueOnce(new Error('mongo is down'))
      .mockResolvedValueOnce(undefined);
    const { emitWatchdogEvent } = await import('../event-bus.js');

    emitWatchdogEvent(makeEvent());

    await vi.waitFor(
      () => {
        expect(insertOneMock).toHaveBeenCalledTimes(2);
      },
      { timeout: 10_000, interval: 100 },
    );
  });

  it('persists multiple events in order', async () => {
    insertOneMock.mockResolvedValue(undefined);
    const { emitWatchdogEvent } = await import('../event-bus.js');
    const firstEvent = makeEvent({ id: 'evt-1' });
    const secondEvent = makeEvent({ id: 'evt-2', domain: 'cert' });

    emitWatchdogEvent(firstEvent);
    emitWatchdogEvent(secondEvent);

    await vi.waitFor(() => {
      expect(insertOneMock).toHaveBeenCalledTimes(2);
    });
    expect(insertOneMock).toHaveBeenNthCalledWith(1, firstEvent);
    expect(insertOneMock).toHaveBeenNthCalledWith(2, secondEvent);
  });
});
