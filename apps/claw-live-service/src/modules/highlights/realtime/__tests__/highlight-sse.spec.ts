import { EventEmitter } from 'node:events';
import { REQUIRE_PERMISSIONS_KEY } from '@claw/shared-entitlements';
import { HighlightErrorCode, HighlightEventType } from '@claw/shared-types';
import {
  HttpException,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';

import { prismaDouble } from '../../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';
import type { HighlightEventDraft } from '../../contracts/types/highlight-event.types';
import { HIGHLIGHT_SSE_DEFAULT_TIMINGS } from '../constants/highlight-sse.constants';
import { HighlightStreamController } from '../controllers/highlight-stream.controller';
import { highlightStreamJobIdSchema } from '../dto/highlight-stream-param.dto';
import { HighlightSseManager } from '../managers/highlight-sse.manager';
import { HighlightStreamJobRepository } from '../repositories/highlight-stream-job.repository';
import { HighlightEventBusService } from '../services/highlight-event-bus.service';
import { createFakeRedis } from './support/highlight-fake-redis';

// `GET /highlights/jobs/:id/stream` (architecture 2.7): ownership, the snapshot-first order,
// no lost or repeated frame, limits, heartbeat and the periodic recheck.
const status = (percent: number): HighlightEventDraft => ({
  type: HighlightEventType.JOB_STATUS,
  data: {
    status: 'RUNNING' as never,
    progressPercent: percent,
    pauseReason: null,
    failureCode: null,
  },
});

class FakeResponse extends EventEmitter {
  readonly chunks: string[] = [];
  head: { code: number; headers: Record<string, string> } | undefined;
  ended = false;

  writeHead(code: number, headers: Record<string, string>): void {
    this.head = { code, headers };
  }

  write(chunk: string): boolean {
    this.chunks.push(chunk);
    return true;
  }

  end(): void {
    this.ended = true;
  }

  frames(): { id: string; seq: number; type: string; data: Record<string, unknown> }[] {
    return this.chunks
      .filter((chunk) => chunk.startsWith('id: '))
      .map((chunk) => JSON.parse(chunk.slice(chunk.indexOf('data: ') + 6)));
  }
}

const OWNER = 'user-1';

function build(options: { views?: boolean; recheckMs?: number; heartbeatMs?: number } = {}) {
  const fake = createFakeRedis();
  const bus = new HighlightEventBusService(fake.redis as never);
  const jobs = new Map<string, { userId: string; status: string }>([
    ['job-1', { userId: OWNER, status: 'RUNNING' }],
  ]);
  const findFirst = vi.fn(async ({ where }: { where: { id: string; userId: string } }) => {
    const job = jobs.get(where.id);
    return job?.userId === where.userId ? { status: job.status } : null;
  });
  const snapshot = vi.fn(async (userId: string, jobId: string) =>
    jobs.get(jobId)?.userId === userId ? ({ id: jobId, progressPercent: 5 } as never) : null,
  );
  const manager = new HighlightSseManager(
    bus,
    new HighlightStreamJobRepository(prismaDouble({ highlightJob: { findFirst } })),
    { recheckMs: options.recheckMs ?? 60_000, heartbeatMs: options.heartbeatMs ?? 60_000 },
    options.views === false ? undefined : { snapshot },
  );
  const open = async (userId = OWNER, jobId = 'job-1') => {
    const response = new FakeResponse();
    const connection = await manager.stream({ jobId, userId }, response as never);
    return { connection, response };
  };
  return { ...fake, bus, jobs, snapshot, findFirst, manager, open };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

beforeEach(() => {
  vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe('who may open a stream', () => {
  it.each([
    ['another user', 'user-2', 'job-1'],
    ['an unknown job', OWNER, 'job-404'],
  ])('answers 404 to %s without a byte and without subscribing', async (_name, user, jobId) => {
    const world = build();
    const response = new FakeResponse();

    const attempt = world.manager.stream({ jobId, userId: user }, response as never);

    await expect(attempt).rejects.toBeInstanceOf(NotFoundException);
    await attempt.catch((error: NotFoundException) => {
      expect(error.getResponse()).toMatchObject({
        errorCode: HighlightErrorCode.HIGHLIGHT_NOT_FOUND,
      });
    });
    expect(response.head).toBeUndefined();
    expect(response.chunks).toEqual([]);
    expect(response.ended).toBe(false);
    expect(world.snapshot).not.toHaveBeenCalled();
    expect(world.subscriber.subscribe).not.toHaveBeenCalled();
  });

  it('answers 404 with nothing written when the job vanishes before the snapshot', async () => {
    const world = build();
    world.snapshot.mockResolvedValueOnce(null as never);
    const response = new FakeResponse();

    await expect(
      world.manager.stream({ jobId: 'job-1', userId: OWNER }, response as never),
    ).rejects.toBeInstanceOf(NotFoundException);

    expect(response.chunks).toEqual([]);
    expect(response.ended).toBe(false);
    expect(world.manager.openStreams(OWNER)).toBe(0);
    expect(world.channels.size).toBe(0);
  });

  it('answers 503 while no module provides the job view', async () => {
    await expect(build({ views: false }).open()).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
  });

  it('allows 10 streams a user, also when opened at once, and frees closed ones', async () => {
    const world = build();

    const results = await Promise.allSettled(Array.from({ length: 14 }, () => world.open()));

    const refused = results.filter((result) => result.status === 'rejected');
    expect(refused).toHaveLength(4);
    expect((refused[0] as PromiseRejectedResult).reason).toBeInstanceOf(HttpException);
    expect((refused[0] as PromiseRejectedResult).reason.getStatus()).toBe(429);
    const [first] = results.flatMap((result) =>
      result.status === 'fulfilled' ? [result.value] : [],
    );
    first!.response.emit('close');
    expect(world.manager.openStreams(OWNER)).toBe(9);
    await expect(world.open()).resolves.toBeDefined();
    world.manager.onModuleDestroy();
    expect(world.manager.openStreams(OWNER)).toBe(0);
    expect(world.channels.size).toBe(0);
  });

  // Reading the own job needs no feature permission (design 19); the manager scopes by owner.
  it('requires no feature permission and a bounded id', () => {
    expect(Reflect.getMetadata(REQUIRE_PERMISSIONS_KEY, HighlightStreamController)).toBeUndefined();
    expect(highlightStreamJobIdSchema.safeParse('cm1abc').success).toBe(true);
    for (const bad of ['../x', 'a b', 'a'.repeat(129), '']) {
      expect(highlightStreamJobIdSchema.safeParse(bad).success).toBe(false);
    }
    expect(HIGHLIGHT_SSE_DEFAULT_TIMINGS.heartbeatMs).toBe(15_000);
  });
});

describe('frame order', () => {
  it('sends a database snapshot first, carrying the newest sequence, then only newer frames', async () => {
    const world = build();
    await world.bus.publish('job-1', status(1));
    await world.bus.publish('job-1', status(2));

    const { response } = await world.open();
    await world.bus.publish('job-1', status(3));

    expect(response.head?.code).toBe(200);
    expect(response.head?.headers['Content-Type']).toContain('text/event-stream');
    expect(response.frames().map((frame) => [frame.type, frame.seq])).toEqual([
      ['job.snapshot', 2],
      ['job.status', 3],
    ]);
    expect(response.frames()[0]).toMatchObject({ id: 'job-1:2', data: { job: { id: 'job-1' } } });
  });

  it('loses and repeats nothing published while the snapshot is read', async () => {
    const world = build();
    await world.bus.publish('job-1', status(1));
    world.snapshot.mockImplementationOnce(async () => {
      await world.bus.publish('job-1', status(2));
      await world.bus.publish('job-1', status(3));
      return { id: 'job-1' } as never;
    });

    const { response } = await world.open();
    await world.bus.publish('job-1', status(4));

    expect(response.frames().map((frame) => frame.seq)).toEqual([1, 2, 3, 4]);
    expect(response.frames()[0]?.type).toBe('job.snapshot');
  });

  it('stays open after the job ended, for publication frames', async () => {
    const world = build({ recheckMs: 10 });
    const { response } = await world.open();
    world.jobs.get('job-1')!.status = 'COMPLETED';
    await settle();
    await world.bus.publish('job-1', status(100));

    expect(response.ended).toBe(false);
    expect(response.frames()).toHaveLength(2);
    world.manager.onModuleDestroy();
  });

  it('sends a new snapshot when the sequence went backwards, so later frames are not dropped', async () => {
    const world = build();
    for (let step = 1; step <= 3; step += 1) await world.bus.publish('job-1', status(step));
    const { connection, response } = await world.open();

    await world.bus.discard('job-1');
    await connection.recheck();
    await world.bus.publish('job-1', status(50));

    expect(response.frames().map((frame) => [frame.type, frame.seq])).toEqual([
      ['job.snapshot', 3],
      ['job.snapshot', 0],
      ['job.status', 1],
    ]);
    world.manager.onModuleDestroy();
  });
});

describe('while open', () => {
  it('writes a heartbeat comment', async () => {
    const world = build({ heartbeatMs: 5 });
    const { response } = await world.open();
    await settle();

    expect(response.chunks).toContain(': heartbeat\n\n');
    world.manager.onModuleDestroy();
    const written = response.chunks.length;
    await settle();
    expect(response.chunks).toHaveLength(written);
  });

  it.each([
    ['deleted', (jobs: Map<string, unknown>) => jobs.delete('job-1')],
    [
      'being deleted',
      (jobs: Map<string, unknown>) => jobs.set('job-1', { userId: OWNER, status: 'DELETING' }),
    ],
    [
      'no longer the viewer’s',
      (jobs: Map<string, unknown>) => jobs.set('job-1', { userId: 'x', status: 'RUNNING' }),
    ],
  ])('closes once the job is %s', async (_name, change) => {
    const world = build({ recheckMs: 10 });
    const { response } = await world.open();

    change(world.jobs);
    await settle();

    expect(response.ended).toBe(true);
    expect(world.manager.openStreams(OWNER)).toBe(0);
    expect(world.channels.size).toBe(0);
  });

  it('ends the stream, without an HTTP error, when opening fails after the snapshot', async () => {
    const world = build();
    world.redis.lrange.mockRejectedValueOnce(new Error('redis down'));

    const { response } = await world.open();

    expect(response.head?.code).toBe(200);
    expect(response.ended).toBe(true);
    expect(world.manager.openStreams(OWNER)).toBe(0);
  });

  it('answers an HTTP error when opening fails before the snapshot', async () => {
    const world = build();
    world.redis.get.mockRejectedValueOnce(new Error('redis down'));

    await expect(world.open()).rejects.toThrow('redis down');
    expect(world.manager.openStreams(OWNER)).toBe(0);
    expect(world.channels.size).toBe(0);
  });

  it('survives a failing recheck', async () => {
    const world = build({ recheckMs: 10 });
    const { response } = await world.open();
    world.findFirst.mockRejectedValue(new Error('db down'));

    await settle();

    expect(response.ended).toBe(false);
    world.manager.onModuleDestroy();
  });

  it('cleans up when the viewer leaves while the stream is still opening', async () => {
    const world = build();
    const response = new FakeResponse();
    world.snapshot.mockImplementationOnce(async () => {
      response.emit('close');
      return { id: 'job-1' } as never;
    });

    await world.manager.stream({ jobId: 'job-1', userId: OWNER }, response as never);

    expect(response.chunks).toEqual([]);
    expect(world.manager.openStreams(OWNER)).toBe(0);
    expect(world.channels.size).toBe(0);
  });
});
