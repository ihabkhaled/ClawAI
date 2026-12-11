import { vi } from 'vitest';
import { StreamEventType } from '../../../../common/enums';
import {
  CHAT_STREAM_CHANNEL,
  CHAT_STREAM_REPLAY_LIMIT,
} from '../../constants/chat-stream-bus.constants';
import { ChatStreamBusService } from '../chat-stream-bus.service';
import type { StreamEvent } from '../../types/stream.types';

type MessageHandler = (channel: string, payload: string) => void;

function build(overrides: { evalRejects?: boolean; lrangeRejects?: boolean } = {}) {
  let messageHandler: MessageHandler | null = null;
  let readyHandler: (() => void) | null = null;

  const redis = {
    eval: vi.fn(() =>
      overrides.evalRejects === true ? Promise.reject(new Error('redis down')) : Promise.resolve(1),
    ),
    lrange: vi.fn((): Promise<string[]> =>
      overrides.lrangeRejects === true
        ? Promise.reject(new Error('redis down'))
        : Promise.resolve<string[]>([]),
    ),
    del: vi.fn(() => Promise.resolve(1)),
  };
  const subscriber = {
    subscribe: vi.fn(() => Promise.resolve()),
    onMessage: vi.fn((handler: MessageHandler) => {
      messageHandler = handler;
    }),
    onReady: vi.fn((handler: () => void) => {
      readyHandler = handler;
    }),
  };

  const service = new ChatStreamBusService(redis as never, subscriber as never);
  return {
    service,
    redis,
    subscriber,
    emitMessage: (channel: string, payload: string) => messageHandler?.(channel, payload),
    fireReady: () => readyHandler?.(),
  };
}

const frame: StreamEvent = { threadId: 'thread-1', type: 'content_delta' } as StreamEvent;

describe('ChatStreamBusService', () => {
  it('refuses a frame whose threadId could break the JSON the Lua script builds', () => {
    // The id is concatenated into a JSON string inside Lua. A quote would
    // produce a frame every client on the thread fails to parse, so it is
    // rejected here rather than escaped downstream.
    const { service, redis } = build();

    service.publish({ ...frame, threadId: 'evil","x":"' });

    expect(redis.eval).not.toHaveBeenCalled();
  });

  it('delivers locally when the Redis fan-out fails, instead of going silent', async () => {
    // A single-replica install must degrade to exactly its old behaviour. Other
    // replicas miss the frame, but the answer is still written to the database
    // and the client's poll finds it.
    const { service } = build({ evalRejects: true });
    const received: StreamEvent[] = [];
    service.onEvent((event) => received.push(event));

    service.publish(frame);
    await new Promise((resolve) => setImmediate(resolve));

    expect(received).toHaveLength(1);
    expect(received[0]?.threadId).toBe('thread-1');
  });

  it('does not deliver a frame published on a different channel', async () => {
    const { service, emitMessage } = build();
    const received: StreamEvent[] = [];
    service.onEvent((event) => received.push(event));
    await service.onModuleInit();

    emitMessage('some:other:channel', JSON.stringify(frame));

    expect(received).toHaveLength(0);
  });

  it('drops an unparsable frame without tearing down the subscription', async () => {
    // An exception escaping the subscriber callback would end the subscription
    // for the whole replica, leaving every SSE connection it serves open and
    // permanently silent.
    const { service, emitMessage } = build();
    const received: StreamEvent[] = [];
    service.onEvent((event) => received.push(event));
    await service.onModuleInit();

    expect(() => emitMessage(CHAT_STREAM_CHANNEL, 'not json')).not.toThrow();
    emitMessage(CHAT_STREAM_CHANNEL, JSON.stringify(frame));

    expect(received).toHaveLength(1);
  });

  it('re-subscribes when the connection comes back', async () => {
    // ioredis restores the connection silently but not the subscription. A
    // replica that is connected-but-unsubscribed looks exactly like a model
    // that stopped responding.
    const { service, subscriber, fireReady } = build();
    await service.onModuleInit();
    expect(subscriber.subscribe).toHaveBeenCalledTimes(1);

    fireReady();
    await new Promise((resolve) => setImmediate(resolve));

    expect(subscriber.subscribe).toHaveBeenCalledTimes(2);
  });

  it('returns an empty replay rather than refusing to open the stream', async () => {
    // A replay is a convenience. Throwing here would turn a degraded reconnect
    // into no reconnect at all.
    const { service } = build({ lrangeRejects: true });

    await expect(service.replay('thread-1')).resolves.toEqual([]);
  });

  it('skips unparsable entries in the replay buffer', async () => {
    const { service, redis } = build();
    redis.lrange.mockResolvedValueOnce([JSON.stringify(frame), 'corrupt', JSON.stringify(frame)]);

    await expect(service.replay('thread-1')).resolves.toHaveLength(2);
  });

  describe('resuming after a known sequence (D4)', () => {
    // Nest auto-assigned a wire id from a per-connection counter, unrelated to
    // this application's own `eventId`, so a reconnect could never say "I
    // already have up to N" — every reconnect replayed the whole buffer. This
    // is the half that makes the wire id worth having: the ability to use it.
    function frameAt(sequence: number): StreamEvent {
      return { ...frame, sequence } as StreamEvent;
    }

    it('returns only frames after the given sequence', async () => {
      const { service, redis } = build();
      redis.lrange.mockResolvedValueOnce([1, 2, 3, 4, 5].map((n) => JSON.stringify(frameAt(n))));

      const result = await service.replay('thread-1', 3);

      expect(result.map((f) => f.sequence)).toEqual([4, 5]);
    });

    it('returns the whole buffer when no sequence is given, unchanged', async () => {
      const { service, redis } = build();
      redis.lrange.mockResolvedValueOnce([1, 2, 3].map((n) => JSON.stringify(frameAt(n))));

      const result = await service.replay('thread-1');

      expect(result.map((f) => f.sequence)).toEqual([1, 2, 3]);
    });

    it('returns nothing when the client is already caught up', async () => {
      const { service, redis } = build();
      redis.lrange.mockResolvedValueOnce([1, 2, 3].map((n) => JSON.stringify(frameAt(n))));

      const result = await service.replay('thread-1', 3);

      expect(result).toEqual([]);
    });

    it('returns what is left, after a gap marker, when the requested sequence has rolled off', async () => {
      // The buffer is capped at CHAT_STREAM_REPLAY_LIMIT; a client that has
      // been offline long enough to fall behind the whole window gets
      // everything that is left, and is told that frames 11-49 are gone.
      const { service, redis } = build();
      redis.lrange.mockResolvedValueOnce([50, 51, 52].map((n) => JSON.stringify(frameAt(n))));

      const result = await service.replay('thread-1', 10);

      expect(result.map((f) => f.sequence)).toEqual([49, 50, 51, 52]);
      expect(result[0]?.type).toBe(StreamEventType.REPLAY_TRUNCATED);
    });

    it('treats a frame with no sequence field as sequence 0', async () => {
      // `frame` carries no `sequence`. Coercing the missing value to 0 (rather
      // than, say, Infinity or throwing) is what makes "after 0" correctly
      // exclude it and "no afterSequence at all" correctly include it.
      const { service, redis } = build();
      redis.lrange.mockResolvedValueOnce([JSON.stringify(frame)]);
      const afterZero = await service.replay('thread-1', 0);
      expect(afterZero).toEqual([]);

      redis.lrange.mockResolvedValueOnce([JSON.stringify(frame)]);
      const wholeBuffer = await service.replay('thread-1');
      expect(wholeBuffer).toHaveLength(1);
    });
  });

  describe('a replay never crosses a run boundary', () => {
    // Clearing the buffer at the start of a run is fire-and-forget, so a client
    // attaching in that window used to read the previous run's DONE first and
    // stop listening. The boundary is now read from the frames themselves.
    function typed(type: StreamEventType, sequence: number): string {
      return JSON.stringify({ ...frame, type, sequence });
    }

    it('drops the previous run terminal DONE when the next run has started', async () => {
      const { service, redis } = build();
      redis.lrange.mockResolvedValueOnce([
        typed(StreamEventType.REQUEST_ACCEPTED, 1),
        typed(StreamEventType.CONTENT_DELTA, 2),
        typed(StreamEventType.DONE, 3),
        typed(StreamEventType.REQUEST_ACCEPTED, 4),
        typed(StreamEventType.CONTENT_DELTA, 5),
      ]);

      const result = await service.replay('thread-1');

      expect(result.map((f) => f.sequence)).toEqual([4, 5]);
      expect(result.some((f) => f.type === StreamEventType.DONE)).toBe(false);
    });

    it('keeps a finished run whole when no newer run follows it', async () => {
      const { service, redis } = build();
      redis.lrange.mockResolvedValueOnce([
        typed(StreamEventType.REQUEST_ACCEPTED, 1),
        typed(StreamEventType.CONTENT_DELTA, 2),
        typed(StreamEventType.DONE, 3),
      ]);

      const result = await service.replay('thread-1');

      expect(result.map((f) => f.type)).toEqual([
        StreamEventType.REQUEST_ACCEPTED,
        StreamEventType.CONTENT_DELTA,
        StreamEventType.DONE,
      ]);
    });

    it('returns a buffer with no run start unchanged', async () => {
      const { service, redis } = build();
      redis.lrange.mockResolvedValueOnce([
        typed(StreamEventType.CONTENT_DELTA, 7),
        typed(StreamEventType.DONE, 8),
      ]);

      const result = await service.replay('thread-1');

      expect(result.map((f) => f.sequence)).toEqual([7, 8]);
    });

    it('still resumes after a sequence inside the latest run', async () => {
      const { service, redis } = build();
      redis.lrange.mockResolvedValueOnce([
        typed(StreamEventType.DONE, 3),
        typed(StreamEventType.REQUEST_ACCEPTED, 4),
        typed(StreamEventType.CONTENT_DELTA, 5),
        typed(StreamEventType.CONTENT_DELTA, 6),
      ]);

      const result = await service.replay('thread-1', 4);

      expect(result.map((f) => f.sequence)).toEqual([5, 6]);
    });
  });

  describe('a replay that lost frames says so (ADR-287)', () => {
    function buffered(from: number, to: number, firstType?: StreamEventType): string[] {
      return Array.from({ length: to - from + 1 }, (_, index) =>
        JSON.stringify({
          ...frame,
          type: index === 0 && firstType !== undefined ? firstType : StreamEventType.CONTENT_DELTA,
          sequence: from + index,
          eventId: `thread-1:${String(from + index)}`,
        }),
      );
    }

    it('marks a fresh replay whose run start was pushed out of the full buffer', async () => {
      const { service, redis } = build();
      redis.lrange.mockResolvedValueOnce(buffered(51, 150));

      const result = await service.replay('thread-1');

      expect(result).toHaveLength(CHAT_STREAM_REPLAY_LIMIT + 1);
      expect(result[0]).toMatchObject({
        type: StreamEventType.REPLAY_TRUNCATED,
        threadId: 'thread-1',
        sequence: 50,
        eventId: 'thread-1:gap:50',
      });
      expect(result[1]?.sequence).toBe(51);
    });

    it('does not mark a full buffer that still holds the start of the run', async () => {
      const { service, redis } = build();
      redis.lrange.mockResolvedValueOnce(buffered(51, 150, StreamEventType.REQUEST_ACCEPTED));

      const result = await service.replay('thread-1');

      expect(result).toHaveLength(CHAT_STREAM_REPLAY_LIMIT);
      expect(result.some((f) => f.type === StreamEventType.REPLAY_TRUNCATED)).toBe(false);
    });

    it('does not mark a buffer below the cap, which has never been trimmed', async () => {
      const { service, redis } = build();
      redis.lrange.mockResolvedValueOnce(buffered(51, 60));

      const result = await service.replay('thread-1');

      expect(result.map((f) => f.sequence)).toEqual([51, 52, 53, 54, 55, 56, 57, 58, 59, 60]);
    });

    it('does not mark a resume whose next frame is still buffered', async () => {
      const { service, redis } = build();
      redis.lrange.mockResolvedValueOnce(buffered(51, 150));

      const result = await service.replay('thread-1', 50);

      expect(result[0]?.sequence).toBe(51);
      expect(result.some((f) => f.type === StreamEventType.REPLAY_TRUNCATED)).toBe(false);
    });

    it('marks a resume that is exactly one frame behind the buffer', async () => {
      const { service, redis } = build();
      redis.lrange.mockResolvedValueOnce(buffered(51, 150));

      const result = await service.replay('thread-1', 49);

      expect(result[0]).toMatchObject({ type: StreamEventType.REPLAY_TRUNCATED, sequence: 50 });
    });

    it('marks a resume that missed the end of one run before the next one started', async () => {
      // Frames 5-8 were dropped by the new run's reset, not by the cap. The
      // reader still never saw them.
      const { service, redis } = build();
      redis.lrange.mockResolvedValueOnce(buffered(9, 10, StreamEventType.REQUEST_ACCEPTED));

      const result = await service.replay('thread-1', 4);

      expect(result.map((f) => f.type)).toEqual([
        StreamEventType.REPLAY_TRUNCATED,
        StreamEventType.REQUEST_ACCEPTED,
        StreamEventType.CONTENT_DELTA,
      ]);
    });

    it('says nothing about an empty buffer', async () => {
      const { service } = build();

      await expect(service.replay('thread-1', 4)).resolves.toEqual([]);
    });

    it('is seen by a replica that published none of the frames', async () => {
      // Production runs four replicas: the one that generates and the one the
      // browser reconnects to are different processes sharing only Redis.
      const list: string[] = [];
      let sequence = 0;
      const sharedRedis = {
        // What CHAT_STREAM_PUBLISH_SCRIPT does: INCR, RPUSH, LTRIM to the cap.
        eval: vi.fn(
          (_s: string, _n: number, _k1: string, _k2: string, _c: string, json: string) => {
            sequence += 1;
            list.push(
              `{"eventId":"thread-1:${String(sequence)}","sequence":${String(sequence)},${json.slice(1)}`,
            );
            list.splice(0, Math.max(0, list.length - CHAT_STREAM_REPLAY_LIMIT));
            return Promise.resolve(sequence);
          },
        ),
        lrange: vi.fn(() => Promise.resolve([...list])),
        del: vi.fn(() => Promise.resolve(1)),
      };
      const subscriber = { subscribe: vi.fn(), onMessage: vi.fn(), onReady: vi.fn() };
      const writer = new ChatStreamBusService(sharedRedis as never, subscriber as never);
      const reader = new ChatStreamBusService(sharedRedis as never, subscriber as never);

      writer.publish({ threadId: 'thread-1', type: StreamEventType.REQUEST_ACCEPTED });
      for (let index = 0; index < 130; index += 1) {
        writer.publish({ threadId: 'thread-1', type: StreamEventType.CONTENT_DELTA, delta: 'a' });
      }
      const result = await reader.replay('thread-1', 5);

      expect(result[0]).toMatchObject({ type: StreamEventType.REPLAY_TRUNCATED, sequence: 31 });
      expect(result).toHaveLength(CHAT_STREAM_REPLAY_LIMIT + 1);
    });
  });

  it('clears the replay buffer without touching the sequence counter', async () => {
    // Resetting the sequence would restart numbering at 1, and the browser
    // discards a progress stage whose sequence is below one already rendered.
    const { service, redis } = build();

    await service.resetReplay('thread-1');

    expect(redis.del).toHaveBeenCalledTimes(1);
    expect(redis.del).toHaveBeenCalledWith(expect.stringContaining('replay'));
    expect(redis.del).not.toHaveBeenCalledWith(expect.stringContaining('seq'));
  });
});
