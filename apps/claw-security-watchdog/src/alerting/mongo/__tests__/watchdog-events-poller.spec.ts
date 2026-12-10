import { ObjectId } from 'mongodb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { WatchdogEvent } from '../../types/alerting.types';
import { WatchdogEventsPoller } from '../watchdog-events-poller';

const { find, findOne, updateOne } = vi.hoisted(() => ({
  find: vi.fn(),
  findOne: vi.fn(),
  updateOne: vi.fn(),
}));

vi.mock('../../../shared/mongo-client', () => ({
  getWatchdogEventsCollection: async () => ({ find }),
  getDatabase: async () => ({ collection: () => ({ findOne, updateOne }) }),
}));

const AT = Date.parse('2026-12-05T10:00:00.000Z') / 1000;
const events = [1, 2, 3].map((n) => ({
  _id: ObjectId.createFromTime(AT + n * 600),
  id: `e${n}`,
})) as unknown as (WatchdogEvent & { _id: ObjectId })[];

function filterOf(call: number): { _id?: { $gt: ObjectId } } {
  return find.mock.calls[call]?.[0] as { _id?: { $gt: ObjectId } };
}

describe('WatchdogEventsPoller cursor', () => {
  let stored: ObjectId | null;

  beforeEach(() => {
    stored = null;
    find.mockReset();
    find.mockImplementation((filter: { _id?: { $gt: ObjectId } }) => {
      const after = filter._id?.$gt.toHexString() ?? '';
      const rows = events.filter((event) => event._id.toHexString() > after);
      const chain = { sort: () => chain, limit: () => chain, toArray: async () => rows };
      return chain;
    });
    findOne.mockReset();
    findOne.mockImplementation(async () => (stored === null ? null : { cursor: stored }));
    updateOne.mockReset();
    updateOne.mockImplementation(async (_filter, update: { $set: { cursor: ObjectId } }) => {
      stored = update.$set.cursor;
    });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('saves where it got to, and a restarted poller reads only from just before it', async () => {
    const handled: string[] = [];
    const handler = async (event: WatchdogEvent) => void handled.push(event.id);
    await new WatchdogEventsPoller(handler, 90).pollOnce();
    expect(stored).toEqual(events[2]?._id);
    expect(find.mock.calls[0]?.[1]).toEqual({ hint: { _id: 1 } });

    handled.length = 0;
    await new WatchdogEventsPoller(handler, 90).pollOnce();

    // One minute is read again; the two events 10 and 20 minutes back are not.
    expect(handled).toEqual(['e3']);
    expect(filterOf(1)._id?.$gt.getTimestamp().getTime()).toBe((AT + 1800 - 60) * 1000);
  });

  it('saves only the events handled before one failed', async () => {
    await new WatchdogEventsPoller(async (event) => {
      if (event.id === 'e2') throw new Error('mongo is down');
    }, 90).pollOnce();
    expect(stored).toEqual(events[0]?._id);
  });

  it('keeps alerting when the cursor cannot be read or saved', async () => {
    findOne.mockRejectedValue(new Error('down'));
    updateOne.mockRejectedValue(new Error('down'));
    const handled: string[] = [];
    await new WatchdogEventsPoller(async (e) => void handled.push(e.id), 90).pollOnce();
    expect(handled).toEqual(['e1', 'e2', 'e3']);
  });

  it('start() returns before the backlog is handled', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    const handled: string[] = [];
    const poller = new WatchdogEventsPoller(
      (event) =>
        new Promise<void>(() => {
          handled.push(event.id);
        }),
      90,
    );

    await poller.start();

    await vi.waitFor(() => expect(handled).toEqual(['e1']));
    poller.stop();
  });
});
