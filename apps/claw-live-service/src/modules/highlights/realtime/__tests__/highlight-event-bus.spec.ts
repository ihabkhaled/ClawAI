import {
  HighlightActivityKind,
  HighlightEventType,
  HighlightStage,
  type HighlightStreamEvent,
} from '@claw/shared-types';
import { Logger } from '@nestjs/common';

import { HIGHLIGHT_EVENT_MAX_BYTES } from '../../contracts/constants/highlight-realtime.constants';
import type { HighlightEventDraft } from '../../contracts/types/highlight-event.types';
import { HighlightEventBusService } from '../services/highlight-event-bus.service';
import { formatStreamFrame, parseStreamFrame } from '../utilities/highlight-stream-frame.utility';
import { createFakeRedis } from './support/highlight-fake-redis';

const activity = (text: string): HighlightEventDraft => ({
  type: HighlightEventType.ACTIVITY,
  data: {
    stage: HighlightStage.RESEARCH,
    kind: Object.values(HighlightActivityKind)[0]!,
    text,
    host: null,
    url: null,
  },
});

function build() {
  const fake = createFakeRedis();
  const bus = new HighlightEventBusService(fake.redis as never);
  return { ...fake, bus };
}

beforeEach(() => {
  vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe('publishing', () => {
  it('numbers frames per job and keeps them for replay on the highlight keys', async () => {
    const { bus, redis, lists } = build();

    await bus.publish('job-1', activity('first'));
    await bus.publish('job-1', activity('second'));
    await bus.publish('job-2', activity('other'));

    expect(redis.eval.mock.calls[0]?.slice(1, 5)).toEqual([
      2,
      'claw:highlight:seq:job-1',
      'claw:highlight:replay:job-1',
      'claw:highlight:job:job-1',
    ]);
    expect(redis.eval.mock.calls[0]?.slice(7)).toEqual([500, 21_600]);
    expect(lists.get('claw:highlight:replay:job-1')).toHaveLength(2);
    const frames = await bus.replay('job-1', 1);
    expect(frames).toEqual([
      expect.objectContaining({ id: 'job-1:2', seq: 2, jobId: 'job-1', type: 'activity' }),
    ]);
    expect(frames[0]).toHaveProperty('at');
    expect(await bus.currentSequence('job-1')).toBe(2);
    expect(await bus.currentSequence('job-9')).toBe(0);
  });

  it('keeps every published frame within 8 KB, counting bytes and the id', async () => {
    const { bus, lists } = build();

    for (let size = 7600; size < 8200; size += 20) {
      await bus.publish('job-1', activity('a'.repeat(size)));
    }
    await bus.publish('job-1', activity('é'.repeat(4000)));

    const stored = lists.get('claw:highlight:replay:job-1') ?? [];
    expect(stored.length).toBeGreaterThan(0);
    for (const frame of stored) {
      expect(Buffer.byteLength(frame, 'utf8')).toBeLessThanOrEqual(HIGHLIGHT_EVENT_MAX_BYTES);
    }
    expect(stored.join('')).not.toContain('é');
  });

  it.each(['job"1', 'job\n1', 'a:b', '', 'x'.repeat(129)])(
    'refuses the job id %j, which would be spliced into the frame',
    async (jobId) => {
      const { bus, redis } = build();

      await bus.publish(jobId, activity('x'));

      expect(redis.eval).not.toHaveBeenCalled();
    },
  );

  it('never throws, and never logs the frame text', async () => {
    const { bus, redis } = build();
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
    redis.eval.mockRejectedValue(new Error('redis down at redis://secret'));

    await expect(bus.publish('job-1', activity('private research query'))).resolves.toBeUndefined();
    await bus.publish('job-1', activity('private research query'.repeat(900)));
    await bus.publish('job-1', {
      type: HighlightEventType.BILLING_UPDATED,
      data: { chargedMicroUsd: 1n as never, approvedMaxMicroUsd: 2 },
    });

    expect(warn).toHaveBeenCalledTimes(3);
    for (const [line] of warn.mock.calls) {
      expect(String(line)).not.toMatch(/private research query|redis:\/\//u);
    }
  });

  it('discards a job, and lets a redis failure surface so the deletion retries', async () => {
    const { bus, redis, lists } = build();
    await bus.publish('job-1', activity('x'));

    await bus.discard('job-1');

    expect(lists.size).toBe(0);
    expect(await bus.currentSequence('job-1')).toBe(0);
    redis.del.mockRejectedValueOnce(new Error('down'));
    await expect(bus.discard('job-1')).rejects.toThrow('down');
  });
});

describe('subscribing', () => {
  it('shares one channel per job and leaves it when the last listener goes', async () => {
    const { bus, subscriber, redis } = build();
    const first: HighlightStreamEvent[] = [];
    const second: HighlightStreamEvent[] = [];

    const leaveFirst = await bus.subscribe('job-1', (event) => first.push(event));
    const leaveSecond = await bus.subscribe('job-1', (event) => second.push(event));
    await bus.publish('job-1', activity('x'));
    await bus.publish('job-2', activity('not mine'));

    expect(redis.duplicate).toHaveBeenCalledTimes(1);
    expect(subscriber.subscribe).toHaveBeenCalledTimes(1);
    expect(first).toHaveLength(1);
    expect(second).toHaveLength(1);
    leaveFirst();
    expect(subscriber.unsubscribe).not.toHaveBeenCalled();
    leaveSecond();
    expect(subscriber.unsubscribe).toHaveBeenCalledWith('claw:highlight:job:job-1');
    bus.onModuleDestroy();
    expect(subscriber.disconnect).toHaveBeenCalled();
  });

  it('makes a second listener wait for the same confirmation, and recovers from a refusal', async () => {
    const { bus, subscriber } = build();
    let confirm: () => void = () => {};
    subscriber.subscribe.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          confirm = resolve;
        }),
    );
    const ready: string[] = [];
    const one = bus.subscribe('job-1', () => {}).then(() => ready.push('one'));
    const two = bus.subscribe('job-1', () => {}).then(() => ready.push('two'));
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(ready).toEqual([]);
    confirm();
    await Promise.all([one, two]);

    subscriber.subscribe.mockRejectedValueOnce(new Error('refused'));
    await expect(bus.subscribe('job-2', () => {})).rejects.toThrow('refused');
    await bus.subscribe('job-2', () => {});
    expect(subscriber.subscribe).toHaveBeenCalledTimes(3);
  });

  it('keeps delivering when one listener throws', async () => {
    const { bus } = build();
    const seen = vi.fn();
    await bus.subscribe('job-1', () => {
      throw new Error('listener bug');
    });
    await bus.subscribe('job-1', seen);

    await bus.publish('job-1', activity('x'));

    expect(seen).toHaveBeenCalledTimes(1);
  });
});

describe('frame parsing', () => {
  const frame = { id: 'job-1:3', seq: 3, jobId: 'job-1', type: 'activity', at: 'now', data: {} };

  it('writes the id, the type and one data line', () => {
    expect(formatStreamFrame(frame as never)).toBe(
      `id: job-1:3\nevent: activity\ndata: ${JSON.stringify(frame)}\n\n`,
    );
  });

  it('keeps hostile text inside the data line', () => {
    const written = formatStreamFrame({
      ...frame,
      data: { text: 'a\n\nevent: job.status\ndata: {}' },
    } as never);

    expect(written.split('\n')).toHaveLength(5);
  });

  it.each([
    ['not JSON', '{'],
    ['not an object', '7'],
    ['another job', JSON.stringify({ ...frame, jobId: 'job-2' })],
    ['an id with a line break', JSON.stringify({ ...frame, id: 'job-1:3\nevent: x' })],
    ['an id for another number', JSON.stringify({ ...frame, id: 'job-1:4' })],
    ['an unknown type', JSON.stringify({ ...frame, type: 'activity\ndata: x' })],
    ['no data', JSON.stringify({ ...frame, data: null })],
    ['a fraction as sequence', JSON.stringify({ ...frame, seq: 1.5, id: 'job-1:1.5' })],
  ])('drops %s', (_name, raw) => {
    expect(parseStreamFrame(raw, 'job-1')).toBeNull();
  });

  // Time budget (rules/08 item 7): a frame is bounded by the publisher, and parsing is one JSON read.
  it('rejects a megabyte of hostile text quickly', () => {
    const started = performance.now();

    parseStreamFrame(`${'['.repeat(100_000)}${']'.repeat(100_000)}`, 'job-1');
    parseStreamFrame(`{"id":"${'a'.repeat(1_000_000)}"}`, 'job-1');

    expect(performance.now() - started).toBeLessThan(2000);
  });
});

/**
 * The real Lua script on a real Redis (HIGHLIGHT_TEST_REDIS_URL). Random job ids; the keys it
 * makes are deleted.
 */
describe.skipIf(process.env['HIGHLIGHT_TEST_REDIS_URL'] === undefined)('on a real Redis', () => {
  it('publishes, replays and fans out frames the parser accepts', async () => {
    const { default: Redis } = await import('ioredis');
    const redis = new Redis(process.env['HIGHLIGHT_TEST_REDIS_URL']!);
    const bus = new HighlightEventBusService(redis);
    const jobId = `spec-${String(Date.now())}`;
    const live: HighlightStreamEvent[] = [];
    try {
      await bus.subscribe(jobId, (event) => live.push(event));
      await bus.publish(jobId, activity('one "quoted" é'));
      await bus.publish(jobId, activity('two'));
      for (let attempt = 0; attempt < 100 && live.length < 2; attempt += 1) {
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
      expect(live.map((event) => event.id)).toEqual([`${jobId}:1`, `${jobId}:2`]);
      expect(await bus.replay(jobId, 0)).toEqual(live);
      expect(await bus.currentSequence(jobId)).toBe(2);
      expect(await redis.ttl(`claw:highlight:replay:${jobId}`)).toBeGreaterThan(21_000);
      await bus.discard(jobId);
      expect(await bus.replay(jobId, 0)).toEqual([]);
    } finally {
      await bus.discard(jobId);
      bus.onModuleDestroy();
      redis.disconnect();
    }
  });
});
