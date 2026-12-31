import { Logger } from '@nestjs/common';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { BusinessException } from '../../../../common/errors';
import { ZERO_RETENTION_REDACTED_CONTENT } from '../../constants/zero-retention.constants';
import { RuntimeV2RedisStateMachine } from '../../repositories/__tests__/runtime-v2-redis-state-machine.fake';
import { RuntimeV2Store } from '../../repositories/runtime-v2.store';
import { ZeroRetentionMarkerStore } from '../../repositories/zero-retention-marker.store';
import { ZeroRetentionRepository } from '../../repositories/zero-retention.repository';
import type { ZeroRetentionRunStore } from '../../repositories/zero-retention-run.store';
import type {
  ZeroRetentionMessageRow,
  ZeroRetentionRedisPort,
} from '../../types/zero-retention.types';
import type { RuntimeV2TerminalNotice } from '../../types/runtime-v2-terminal-listener.types';
import type { ChatStreamBusService } from '../chat-stream-bus.service';
import { ZeroRetentionService } from '../zero-retention.service';
import {
  type FindTurnMessages,
  type RedactMessage,
  zeroRetentionPrisma,
} from '../../repositories/__tests__/support-zero-retention-prisma.helper';
import { metadataIs } from '../../../../common/utilities/__tests__/support/metadata-condition.helper';

interface Harness {
  readonly service: ZeroRetentionService;
  readonly markers: Map<string, string>;
  readonly findMany: ReturnType<typeof vi.fn<FindTurnMessages>>;
  readonly update: ReturnType<typeof vi.fn<RedactMessage>>;
  readonly redis: { failSet: boolean; failGet: boolean };
  readonly logs: string[];
  readonly runs: RunsFake;
  readonly resetReplay: ReturnType<typeof vi.fn<(threadId: string) => Promise<void>>>;
}

type RunsFake = {
  readonly [K in 'track' | 'due' | 'isActive' | 'untrack' | 'shortenJournal']: ReturnType<
    typeof vi.fn<ZeroRetentionRunStore[K]>
  >;
};

function harness(rows: ZeroRetentionMessageRow[] = [{ id: 'msg-1', metadata: null }]): Harness {
  const markers = new Map<string, string>();
  const redisFaults = { failSet: false, failGet: false };
  const redis: ZeroRetentionRedisPort = {
    get: async (key) => {
      if (redisFaults.failGet) throw new Error('ECONNRESET user prompt text');
      return markers.get(key) ?? null;
    },
    set: async (key, value) => {
      if (redisFaults.failSet) throw new Error('ECONNRESET user prompt text');
      markers.set(key, value);
    },
  };
  const findMany = vi.fn<FindTurnMessages>(async () => rows);
  const update = vi.fn<RedactMessage>(async () => ({}));
  const runs: RunsFake = {
    track: vi.fn<ZeroRetentionRunStore['track']>(async () => {}),
    due: vi.fn<ZeroRetentionRunStore['due']>(async () => []),
    isActive: vi.fn<ZeroRetentionRunStore['isActive']>(async () => false),
    untrack: vi.fn<ZeroRetentionRunStore['untrack']>(async () => {}),
    shortenJournal: vi.fn<ZeroRetentionRunStore['shortenJournal']>(async () => {}),
  };
  const resetReplay = vi.fn<(threadId: string) => Promise<void>>(async () => {});
  const service = new ZeroRetentionService(
    new ZeroRetentionMarkerStore(redis),
    new ZeroRetentionRepository(zeroRetentionPrisma(findMany, update)),
    new RuntimeV2Store(new RuntimeV2RedisStateMachine()),
    runs as unknown as ZeroRetentionRunStore,
    { resetReplay } as unknown as ChatStreamBusService,
  );
  const logs: string[] = [];
  const capture = (message: unknown): void => {
    logs.push(String(message));
  };
  vi.spyOn(Logger.prototype, 'error').mockImplementation(capture);
  vi.spyOn(Logger.prototype, 'log').mockImplementation(capture);
  return { service, markers, findMany, update, redis: redisFaults, logs, runs, resetReplay };
}

function notice(status: RuntimeV2TerminalNotice['status']): RuntimeV2TerminalNotice {
  return { ownerId: 'user-1', threadId: 'thread-1', runId: 'run-1', status };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('ZeroRetentionService — chat turns', () => {
  it('marks a turn, then purges it on demand', async () => {
    const h = harness();

    await h.service.markChatTurn('thread-1', 'msg-1');
    await expect(h.service.isChatTurnMarked('msg-1')).resolves.toBe(true);
    await h.service.purgeChatTurn('thread-1', 'msg-1');

    expect(h.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'msg-1' },
        data: expect.objectContaining({ content: ZERO_RETENTION_REDACTED_CONTENT }),
      }),
    );
  });

  it('an unmarked turn is not zero-retention', async () => {
    const h = harness();

    await expect(h.service.isChatTurnMarked('msg-9')).resolves.toBe(false);
  });

  it('refuses a turn it cannot mark, and redacts its prompt at once', async () => {
    const h = harness();
    h.redis.failSet = true;

    await expect(h.service.markChatTurn('thread-1', 'msg-1')).rejects.toMatchObject({
      code: 'ZERO_RETENTION_UNAVAILABLE',
    });
    await expect(h.service.markChatTurn('thread-1', 'msg-1')).rejects.toBeInstanceOf(
      BusinessException,
    );
    expect(h.update).toHaveBeenCalled();
  });

  it('reads a failed lookup as "not marked" and logs no error text', async () => {
    const h = harness();
    h.redis.failGet = true;

    await expect(h.service.isChatTurnMarked('msg-1')).resolves.toBe(false);
    expect(h.logs.join('\n')).not.toContain('prompt text');
    expect(h.logs.join('\n')).toContain('Error');
  });

  it('never throws from a purge, and logs ids and counts only', async () => {
    const h = harness();
    h.findMany.mockRejectedValueOnce(new Error('value "secret prompt" violates'));

    await expect(h.service.purgeChatTurn('thread-1', 'msg-1')).resolves.toBeUndefined();
    await h.service.purgeChatTurn('thread-1', 'msg-1');
    const logged = h.logs.join('\n');
    expect(logged).not.toContain('secret prompt');
    expect(logged).toContain('redacted 1 message(s) of turn msg-1');
  });
});

describe('ZeroRetentionService — Runtime V2 runs', () => {
  it('refuses to start a run it cannot mark', async () => {
    const h = harness();
    h.redis.failSet = true;

    await expect(h.service.markRuntimeRun('run-1', 'thread-1')).rejects.toMatchObject({
      code: 'ZERO_RETENTION_UNAVAILABLE',
    });
  });

  it.each(['completed', 'failed', 'cancelled'] as const)(
    'purges a marked run that ended as %s',
    async (status) => {
      const h = harness();
      await h.service.markRuntimeRun('run-1', 'thread-1');

      await h.service.purgeRuntimeRun(notice(status));
      expect(h.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { threadId: 'thread-1', ...metadataIs(['runtimeV2', 'runId'], 'run-1') },
        }),
      );
      expect(h.update).toHaveBeenCalledTimes(1);
    },
  );

  it('purges a paused run too: it is an end state nothing resumes', async () => {
    const h = harness();
    await h.service.markRuntimeRun('run-1', 'thread-1');

    await h.service.purgeRuntimeRun(notice('paused'));
    expect(h.findMany).toHaveBeenCalledTimes(1);
  });

  it('leaves an unmarked run alone', async () => {
    const h = harness();

    await h.service.purgeRuntimeRun(notice('completed'));
    expect(h.findMany).not.toHaveBeenCalled();
  });

  it('keeps the run when the mark cannot be read, without throwing', async () => {
    const h = harness();
    await h.service.markRuntimeRun('run-1', 'thread-1');
    h.redis.failGet = true;

    await expect(h.service.purgeRuntimeRun(notice('completed'))).resolves.toBeUndefined();
    expect(h.findMany).not.toHaveBeenCalled();
  });
});

describe('ZeroRetentionService — nothing of a private run outlives it', () => {
  const run = { runId: 'run-1', threadId: 'thread-1' };

  it('remembers a private run from its start, and refuses one it cannot remember', async () => {
    const h = harness();
    await h.service.markRuntimeRun('run-1', 'thread-1');
    expect(h.runs.track).toHaveBeenCalledWith(run);
    h.runs.track.mockRejectedValueOnce(new Error('down'));
    await expect(h.service.markRuntimeRun('run-2', 'thread-1')).rejects.toMatchObject({
      code: 'ZERO_RETENTION_UNAVAILABLE',
    });
  });

  it('at the end shortens the journal, drops the web replay copy, and comes back once more', async () => {
    const h = harness();
    await h.service.markRuntimeRun('run-1', 'thread-1');
    h.runs.track.mockClear();
    await h.service.purgeRuntimeRun(notice('cancelled'));
    expect(h.runs.shortenJournal).toHaveBeenCalledWith('run-1');
    expect(h.resetReplay).toHaveBeenCalledWith('thread-1');
    // A row written while the Stop was landing is caught by the second pass.
    expect(h.runs.track).toHaveBeenCalledWith(run);
  });

  it('purges a run whose server died: no terminal event ever came', async () => {
    const h = harness();
    h.runs.due.mockResolvedValue([run]);
    await h.service.purgeEndedRuns();
    expect(h.update).toHaveBeenCalledTimes(1);
    expect(h.runs.shortenJournal).toHaveBeenCalledWith('run-1');
    expect(h.runs.untrack).toHaveBeenCalledWith(run);
  });

  it('leaves a run that still works, and looks again later', async () => {
    const h = harness();
    h.runs.due.mockResolvedValue([run]);
    h.runs.isActive.mockResolvedValue(true);
    await h.service.purgeEndedRuns();
    expect(h.findMany).not.toHaveBeenCalled();
    expect(h.runs.track).toHaveBeenCalledWith(run);
    expect(h.runs.untrack).not.toHaveBeenCalled();
  });

  it('keeps a run on the list until its purge worked, and one failure never stops the others', async () => {
    const h = harness();
    const other = { runId: 'run-2', threadId: 'thread-2' };
    h.runs.due.mockResolvedValue([run, other]);
    h.findMany.mockRejectedValueOnce(new Error('value "secret prompt"'));
    await expect(h.service.purgeEndedRuns()).resolves.toBeUndefined();
    expect(h.runs.untrack.mock.calls).toEqual([[other]]);
    h.runs.due.mockRejectedValue(new Error('down "secret prompt"'));
    await expect(h.service.purgeEndedRuns()).resolves.toBeUndefined();
    expect(h.logs.join('\n')).not.toContain('secret prompt');
  });
});
