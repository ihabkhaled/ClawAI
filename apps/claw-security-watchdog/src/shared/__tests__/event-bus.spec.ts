import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { WatchdogEvent } from '../event-bus.js';

const insertManyMock = vi.fn();
const bulkWriteMock = vi.fn();
const getWatchdogEventsCollectionMock = vi.fn(async () => ({
  insertMany: insertManyMock,
  bulkWrite: bulkWriteMock,
}));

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

const inserted = (): (WatchdogEvent & { _id: unknown })[] =>
  insertManyMock.mock.calls.flatMap((call) => call[0] as (WatchdogEvent & { _id: unknown })[]);

/** Holds the first write open, so everything emitted meanwhile stays queued. */
function stallFirstWrite(): () => void {
  let release = (): void => {
    throw new Error('the first write never started');
  };
  insertManyMock.mockImplementationOnce(
    () =>
      new Promise<void>((resolve) => {
        release = resolve;
      }),
  );
  return () => release();
}

describe('event-bus', () => {
  beforeEach(() => {
    vi.resetModules();
    insertManyMock.mockReset();
    bulkWriteMock.mockReset();
  });

  it('never throws synchronously, even when Mongo is unreachable', async () => {
    // Reject only the first attempt: a persistent rejection would leave the retry loop running
    // real timers into a later test.
    getWatchdogEventsCollectionMock.mockRejectedValueOnce(new Error('mongo is down'));
    const { emitWatchdogEvent } = await import('../event-bus.js');

    expect(() => emitWatchdogEvent(makeEvent())).not.toThrow();

    await vi.waitFor(() => expect(bulkWriteMock).toHaveBeenCalledTimes(1), {
      timeout: 10_000,
      interval: 100,
    });
  });

  it('persists the event to the watchdog_events collection once Mongo is reachable', async () => {
    const { emitWatchdogEvent } = await import('../event-bus.js');
    const event = makeEvent();

    emitWatchdogEvent(event);

    await vi.waitFor(() => expect(inserted()).toEqual([{ ...event, _id: expect.anything() }]));
  });

  it('retries a failed write as an upsert of the same documents, so nothing is stored twice', async () => {
    insertManyMock.mockRejectedValueOnce(new Error('connection reset'));
    const { emitWatchdogEvent } = await import('../event-bus.js');

    emitWatchdogEvent(makeEvent());

    await vi.waitFor(() => expect(bulkWriteMock).toHaveBeenCalledTimes(1), {
      timeout: 10_000,
      interval: 100,
    });
    const [first] = inserted();
    expect(bulkWriteMock).toHaveBeenCalledWith([
      { replaceOne: { filter: { _id: first?._id }, replacement: first, upsert: true } },
    ]);
  });

  it('hands each stored batch to a stored-events hook, only after the write', async () => {
    const release = stallFirstWrite();
    const { emitWatchdogEvent, onWatchdogEventsPersisted } = await import('../event-bus.js');
    const hook = vi.fn(async (_events: readonly WatchdogEvent[]) => {});
    onWatchdogEventsPersisted(hook);

    emitWatchdogEvent(makeEvent());
    await vi.waitFor(() => expect(insertManyMock).toHaveBeenCalledTimes(1));
    expect(hook).not.toHaveBeenCalled();
    release();

    await vi.waitFor(() => expect(hook).toHaveBeenCalledTimes(1));
    expect(hook.mock.calls[0]?.[0].map((stored) => stored.id)).toEqual(['evt-1']);
  });

  it('keeps storing events when a stored-events hook fails, and stops calling it once removed', async () => {
    const { emitWatchdogEvent, onWatchdogEventsPersisted } = await import('../event-bus.js');
    const hook = vi.fn(async () => {
      throw new Error('chain is down');
    });
    const unsubscribe = onWatchdogEventsPersisted(hook);

    emitWatchdogEvent(makeEvent({ id: 'one' }));
    await vi.waitFor(() => expect(hook).toHaveBeenCalledTimes(1));
    emitWatchdogEvent(makeEvent({ id: 'two' }));
    await vi.waitFor(() => expect(hook).toHaveBeenCalledTimes(2));
    unsubscribe();
    emitWatchdogEvent(makeEvent({ id: 'three' }));

    await vi.waitFor(() => expect(inserted().map((e) => e.id)).toEqual(['one', 'two', 'three']));
    expect(hook).toHaveBeenCalledTimes(2);
    expect(bulkWriteMock).not.toHaveBeenCalled();
  });

  it('writes what queued up in batches, in order', async () => {
    const release = stallFirstWrite();
    const { emitWatchdogEvent, EVENT_PERSIST_BATCH_SIZE } = await import('../event-bus.js');
    const total = EVENT_PERSIST_BATCH_SIZE * 2 + 1;

    for (let i = 0; i < total; i += 1) emitWatchdogEvent(makeEvent({ id: `evt-${i}` }));
    await vi.waitFor(() => expect(insertManyMock).toHaveBeenCalledTimes(1));
    release();

    await vi.waitFor(() => expect(inserted()).toHaveLength(total));
    expect(insertManyMock.mock.calls.map((call) => (call[0] as unknown[]).length)).toEqual([
      1,
      EVENT_PERSIST_BATCH_SIZE,
      EVENT_PERSIST_BATCH_SIZE,
    ]);
    expect(inserted().map((event) => event.id)).toEqual(
      Array.from({ length: total }, (_, i) => `evt-${i}`),
    );
  });

  it('bounds the queue, counts what it drops and reports the overflow once', async () => {
    const release = stallFirstWrite();
    const bus = await import('../event-bus.js');
    const heard: WatchdogEvent[] = [];
    bus.onWatchdogEvent((event) => {
      if (event.source === bus.EVENT_QUEUE_GAP_SOURCE) heard.push(event);
    });

    bus.emitWatchdogEvent(makeEvent({ id: 'in-flight' }));
    for (let i = 0; i < bus.EVENT_QUEUE_MAX + 50; i += 1) {
      bus.emitWatchdogEvent(makeEvent({ id: `evt-${i}` }));
    }
    // A confirmed threat still gets in when the queue is full of other things.
    bus.emitWatchdogEvent(makeEvent({ id: 'threat', severity: 'confirmed-threat' }));
    await vi.waitFor(() => expect(insertManyMock).toHaveBeenCalledTimes(1));
    release();

    // In flight, the full queue, the one report and the threat.
    await vi.waitFor(() => expect(inserted()).toHaveLength(bus.EVENT_QUEUE_MAX + 3));
    const reports = inserted().filter((event) => event.source === bus.EVENT_QUEUE_GAP_SOURCE);
    expect(reports).toHaveLength(1);
    expect(reports[0]).toMatchObject({
      severity: 'suspicious',
      rawEvidence: { kind: 'monitoring-gap', check: 'event-queue', dropped: 50 },
    });
    expect(heard).toHaveLength(1);
    expect(inserted().some((event) => event.id === 'threat')).toBe(true);
  });
});
