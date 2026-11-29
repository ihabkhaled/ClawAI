// The part of ioredis the job stream uses. `eval` does what the publish script does (the script
// itself is verified against a real Redis when HIGHLIGHT_TEST_REDIS_URL is set).
import { type Mock, vi } from 'vitest';

type MessageListener = (channel: string, message: string) => void;
type AsyncMock<TArgs extends unknown[], TResult> = Mock<(...args: TArgs) => Promise<TResult>>;

export type FakeRedisWorld = {
  redis: {
    eval: AsyncMock<unknown[], number>;
    get: AsyncMock<[string], string | null>;
    lrange: AsyncMock<[string], string[]>;
    del: AsyncMock<string[], number>;
    duplicate: Mock<() => FakeRedisWorld['subscriber']>;
  };
  subscriber: {
    on: Mock<(event: string, listener: MessageListener) => void>;
    subscribe: AsyncMock<[string], void>;
    unsubscribe: AsyncMock<[string], void>;
    disconnect: Mock<() => void>;
  };
  lists: Map<string, string[]>;
  channels: Set<string>;
};

export function createFakeRedis(): FakeRedisWorld {
  const strings = new Map<string, number>();
  const lists = new Map<string, string[]>();
  const channels = new Set<string>();
  const messageListeners: MessageListener[] = [];

  const subscriber: FakeRedisWorld['subscriber'] = {
    on: vi.fn((event: string, listener: MessageListener) => {
      if (event === 'message') messageListeners.push(listener);
    }),
    subscribe: vi.fn(async (channel: string) => {
      channels.add(channel);
    }),
    unsubscribe: vi.fn(async (channel: string) => {
      channels.delete(channel);
    }),
    disconnect: vi.fn(),
  };

  /** Delivers a raw message, as Redis would to this replica. */
  const deliver = (channel: string, message: string): void => {
    if (channels.has(channel)) for (const listener of messageListeners) listener(channel, message);
  };

  const redis: FakeRedisWorld['redis'] = {
    eval: vi.fn(async (...args: unknown[]) => {
      const [, , seqKey = '', replayKey = '', channel = '', json = '', jobId = '', limit] =
        args.map(String);
      const seq = (strings.get(seqKey) ?? 0) + 1;
      strings.set(seqKey, seq);
      const payload = `{"id":"${jobId}:${String(seq)}","seq":${String(seq)},${json.slice(1)}`;
      lists.set(replayKey, [...(lists.get(replayKey) ?? []), payload].slice(-Number(limit)));
      deliver(channel, payload);
      return seq;
    }),
    get: vi.fn(async (key: string) => {
      const value = strings.get(key);
      return value === undefined ? null : String(value);
    }),
    lrange: vi.fn(async (key: string) => lists.get(key) ?? []),
    del: vi.fn(async (...keys: string[]) => {
      for (const key of keys) {
        strings.delete(key);
        lists.delete(key);
      }
      return keys.length;
    }),
    duplicate: vi.fn(() => subscriber),
  };

  return { redis, subscriber, lists, channels };
}
