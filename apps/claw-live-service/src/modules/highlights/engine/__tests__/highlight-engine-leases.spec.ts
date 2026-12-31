import { HighlightStage } from '@claw/shared-types';

import { runBoundedProcess } from '../../../../common/utilities/process.utility';
import { HighlightLeaseLostError } from '../../contracts/errors/highlight-lease-lost.error';
import type { HighlightStageHandler } from '../../contracts/types/highlight-stage.types';
import { HighlightAbortReason } from '../enums/highlight-abort-reason.enum';
import { HighlightLeaseKeeper } from '../managers/highlight-lease-keeper.manager';
import {
  closePrisma,
  createEngine,
  createPrisma,
  done,
  type Engine,
  expireLease,
  freshPrisma,
  makeDue,
  readJob,
  readStage,
  readUnits,
  seedJob,
  waitFor,
  type WorldOptions,
} from './support/highlight-engine-world';

// Leases and fencing (architecture 2.4): claim races, stale writes, lease loss killing child
// processes, cancel and delete mid-unit, shutdown, the kill switch and poison jobs.
let prisma = createPrisma();
const WORK = ['QUEUED', 'RUNNING'] as const;
const engines: Engine[] = [];

function build(options: WorldOptions = {}): Engine {
  const engine = createEngine(prisma, options);
  engines.push(engine);
  return engine;
}

beforeEach(async () => {
  prisma = await freshPrisma(prisma);
});
afterEach(async () => {
  await Promise.all(engines.splice(0).map((engine) => engine.reconciler.onModuleDestroy()));
});
afterAll(async () => {
  await closePrisma(prisma);
});

function claim(engine: Engine, owner: string) {
  return engine.leases.claimNext({ owner, statuses: WORK, ignoreResumeAt: false, leaseMs: 60_000 });
}

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

/** A unit that runs a real child process which never exits, as a download or encode would. */
function childUnit() {
  const seen: { pid: number; signal?: AbortSignal; ended: string } = { pid: 0, ended: '' };
  const handler: Partial<HighlightStageHandler> = {
    runUnit: async (_ctx, _unit, signal) => {
      seen.signal = signal;
      try {
        await runBoundedProcess(
          process.execPath,
          ['-e', `process.stderr.write(process.pid + '\\n'); setInterval(() => {}, 1000)`],
          {
            timeoutMs: 30_000,
            maxOutputBytes: 1024,
            signal,
            onStderrLine: (line) => {
              seen.pid = Number(line);
            },
          },
        );
      } catch (error: unknown) {
        seen.ended = error instanceof Error ? error.message : 'unknown';
        throw error;
      }
      return done();
    },
  };
  return { seen, handler };
}

/** A unit that ignores its signal and returns only when told to. */
function stubbornUnit() {
  let finish: () => void = () => {};
  const finished = new Promise<void>((resolve) => {
    finish = resolve;
  });
  const persist = vi.fn(async () => {});
  const runUnit = vi.fn(async () => {
    await finished;
    return done('late');
  });
  return { runUnit, persist, finish: () => finish() };
}

describe('claim races', () => {
  it('gives one job to exactly one of many claimers', async () => {
    const engine = build();
    await seedJob(prisma);

    const claims = await Promise.all(
      Array.from({ length: 12 }, (_, index) => claim(engine, `worker-${String(index)}`)),
    );

    expect(claims.filter((row) => row !== null)).toHaveLength(1);
    expect(claims.find((row) => row !== null)).toMatchObject({ generation: 1, staleClaims: 1 });
  });

  it('never hands the same job to two claimers when several are waiting', async () => {
    const engine = build();
    const ids = [await seedJob(prisma), await seedJob(prisma), await seedJob(prisma)];

    const claims = await Promise.all(
      Array.from({ length: 10 }, (_, index) => claim(engine, `worker-${String(index)}`)),
    );

    const claimed = claims.flatMap((row) => (row === null ? [] : [row.id]));
    expect(claimed.sort()).toEqual([...ids].sort());
  });

  it('takes the oldest job first and leaves one that is not due, paused or finished', async () => {
    const engine = build();
    await seedJob(prisma, { status: 'COMPLETED' });
    await seedJob(prisma, { status: 'PAUSED_CREDITS' });
    await seedJob(prisma, { status: 'RUNNING', resumeAt: new Date(Date.now() + 60_000) });
    const newer = await seedJob(prisma, { queuedAt: new Date(Date.now() - 1000) });
    const older = await seedJob(prisma, { queuedAt: new Date(Date.now() - 60_000) });

    expect((await claim(engine, 'a'))?.id).toBe(older);
    expect((await claim(engine, 'a'))?.id).toBe(newer);
    expect(await claim(engine, 'a')).toBeNull();
  });

  it('lets two workers run two jobs, each exactly once', async () => {
    const runs: string[] = [];
    const handlers = {
      [HighlightStage.PREFLIGHT]: {
        runUnit: async (ctx: { job: { id: string } }) => {
          runs.push(ctx.job.id);
          await new Promise((resolve) => setTimeout(resolve, 30));
          return done();
        },
      },
    };
    const first = build({ handlers });
    const second = build({ handlers });
    const ids = [await seedJob(prisma), await seedJob(prisma)];

    await Promise.all([first.pass(), second.pass()]);

    expect(runs.sort()).toEqual([...ids].sort());
    for (const id of ids) expect((await readJob(prisma, id)).status).toBe('COMPLETED');
  });
});

describe('stale generation', () => {
  async function twoHolders() {
    const engine = build();
    const jobId = await seedJob(prisma);
    const first = await claim(engine, 'old');
    await expireLease(prisma, jobId);
    const second = await claim(engine, 'new');
    return {
      engine,
      jobId,
      stale: { jobId, generation: first!.generation, owner: 'old' },
      current: { jobId, generation: second!.generation, owner: 'new' },
    };
  }

  it('writes nothing, renews nothing and releases nothing', async () => {
    const { engine, jobId, stale, current } = await twoHolders();
    const write = vi.fn(async () => {});

    await expect(engine.writer.commit(stale, write)).rejects.toBeInstanceOf(
      HighlightLeaseLostError,
    );
    await expect(engine.writer.bookkeep(stale, ['RUNNING'], write)).rejects.toBeInstanceOf(
      HighlightLeaseLostError,
    );
    expect(write).not.toHaveBeenCalled();
    expect(await engine.leases.renew(stale, 60_000)).toBeNull();
    expect(await engine.leases.release(stale, { clean: true })).toBe(false);
    await engine.leases.deferCleanup(stale, new Date());
    expect(await readJob(prisma, jobId)).toMatchObject({
      generation: current.generation,
      leaseOwner: 'new',
      staleClaims: 2,
    });
  });

  it('lets only the current holder write, which resets the poison counter', async () => {
    const { engine, jobId, current } = await twoHolders();
    await prisma.orm.public.HighlightJob.where({ id: jobId }).updateAndCount({ status: 'RUNNING' });

    await engine.writer.commit(current, async () => {});

    expect((await readJob(prisma, jobId)).staleClaims).toBe(0);
  });

  it('rolls back everything the write did when it throws', async () => {
    const { engine, jobId, current } = await twoHolders();
    await prisma.orm.public.HighlightJob.where({ id: jobId }).updateAndCount({ status: 'RUNNING' });

    await expect(
      engine.writer.commit(current, async (tx) => {
        await tx.orm.public.HighlightJob.where({ id: jobId }).updateFirst({ progressPercent: 40 });
        throw new Error('handler bug');
      }),
    ).rejects.toThrow('handler bug');

    expect(await readJob(prisma, jobId)).toMatchObject({ progressPercent: 0, staleClaims: 2 });
  });

  it('refuses a tombstoned job and a job in a state that takes no writes', async () => {
    const { engine, jobId, current } = await twoHolders();
    await expect(engine.writer.commit(current, async () => {})).rejects.toBeInstanceOf(
      HighlightLeaseLostError,
    );
    await prisma.orm.public.HighlightJob.where({ id: jobId }).updateAndCount({ status: 'RUNNING' });
    await prisma.orm.public.HighlightTombstone.create({
      jobId,
      userId: 'user-1',
      jobCreatedAt: new Date(),
    });

    await expect(engine.writer.commit(current, async () => {})).rejects.toBeInstanceOf(
      HighlightLeaseLostError,
    );
  });
});

describe('lease loss while a child process runs', () => {
  it('aborts the signal, kills the child and writes nothing for the loser', async () => {
    const { seen, handler } = childUnit();
    const persist = vi.fn(async () => {});
    const engine = build({ handlers: { [HighlightStage.ACQUIRE]: { ...handler, persist } } });
    const jobId = await seedJob(prisma);
    await engine.reconciler.tick();
    await waitFor(() => seen.pid > 0, 'the child to start');

    // Another worker takes the job.
    await prisma.orm.public.HighlightJob.where({ id: jobId }).updateAndCount((job, { fns }) => ({
      generation: fns.add(job.generation, 1),
      leaseOwner: 'thief',
      leaseExpiresAt: new Date(Date.now() + 60_000),
    }));

    await waitFor(() => engine.reconciler.activeJobs === 0, 'the runner to let go');
    expect(seen.ended).toBe('PROCESS_ABORTED');
    expect(seen.signal?.reason).toBe(HighlightAbortReason.LEASE_LOST);
    await waitFor(() => !isAlive(seen.pid), 'the child to die');
    expect(persist).not.toHaveBeenCalled();
    expect(await readJob(prisma, jobId)).toMatchObject({
      status: 'RUNNING',
      leaseOwner: 'thief',
      generation: 2,
    });
    expect(await readUnits(prisma, jobId, HighlightStage.ACQUIRE)).toMatchObject([
      { status: 'RUNNING', attempts: 1 },
    ]);
  });

  it('keeps a long unit alive with heartbeats alone, without counting them as progress', async () => {
    let release: () => void = () => {};
    const blocked = new Promise<void>((resolve) => {
      release = resolve;
    });
    let signal: AbortSignal | undefined;
    const engine = build({
      timings: { leaseMs: 400, heartbeatMs: 50 },
      handlers: {
        [HighlightStage.PREFLIGHT]: {
          runUnit: async (_ctx, _unit, given) => {
            signal = given;
            await blocked;
            return done();
          },
        },
      },
    });
    const jobId = await seedJob(prisma);
    await engine.reconciler.tick();
    await new Promise((resolve) => setTimeout(resolve, 900));

    const job = await readJob(prisma, jobId);
    expect(signal?.aborted).toBe(false);
    expect(job.leaseExpiresAt!.getTime()).toBeGreaterThan(Date.now());
    expect(job.staleClaims).toBe(1);
    release();
    await waitFor(() => engine.reconciler.activeJobs === 0, 'the job to finish');
  });

  // Regression: the heartbeat accepted only writable states, so one that fired before a QUEUED job
  // was activated read as a lost lease and the engine silently handed the job back.
  it('keeps the lease of a job that is still QUEUED while its activation is slow', async () => {
    const engine = build();
    engine.policy.byVersion.mockImplementation(async (version: number) => {
      await new Promise((resolve) => setTimeout(resolve, 150));
      return { version, config: engine.config };
    });
    const jobId = await seedJob(prisma);

    await engine.pass();

    expect(await readJob(prisma, jobId)).toMatchObject({ status: 'COMPLETED', generation: 2 });
  });

  it('aborts before the lease runs out when the heartbeat hangs', async () => {
    const engine = build();
    const keeper = new HighlightLeaseKeeper(
      { renew: () => new Promise<null>(() => {}) } as never,
      { jobId: 'job', generation: 1, owner: 'me' },
      { ...engine.timings, leaseMs: 400, heartbeatMs: 100 },
      'RUNNING',
    );
    const started = Date.now();
    keeper.start();

    await waitFor(() => keeper.signal.aborted, 'the deadline', 2000);

    expect(keeper.reason).toBe(HighlightAbortReason.LEASE_LOST);
    expect(Date.now() - started).toBeGreaterThanOrEqual(290);
    expect(Date.now() - started).toBeLessThan(400 + 300);
    keeper.stop();
  });
});

describe('cancel and delete mid-unit', () => {
  it('kills the child and ends CANCELLED', async () => {
    const { seen, handler } = childUnit();
    const engine = build({ handlers: { [HighlightStage.ACQUIRE]: handler } });
    const jobId = await seedJob(prisma);
    await engine.reconciler.tick();
    await waitFor(() => seen.pid > 0, 'the child to start');

    await prisma.orm.public.HighlightJob.where({ id: jobId }).updateAndCount({
      status: 'CANCELLING',
    });

    await waitFor(() => engine.reconciler.activeJobs === 0, 'the cancel');
    expect(seen.signal?.reason).toBe(HighlightAbortReason.CANCEL);
    await waitFor(() => !isAlive(seen.pid), 'the child to die');
    const job = await readJob(prisma, jobId);
    expect(job).toMatchObject({ status: 'CANCELLED', leaseOwner: null });
    expect(job.finishedEventPendingAt).not.toBeNull();
    expect(await readStage(prisma, jobId, HighlightStage.ACQUIRE)).toMatchObject({
      status: 'PENDING',
    });
  });

  it('kills the child and then purges a deleted job', async () => {
    const { seen, handler } = childUnit();
    const engine = build({ handlers: { [HighlightStage.ACQUIRE]: handler } });
    const jobId = await seedJob(prisma);
    await engine.reconciler.tick();
    await waitFor(() => seen.pid > 0, 'the child to start');

    await prisma.orm.public.HighlightJob.where({ id: jobId }).updateAndCount({
      status: 'DELETING',
    });
    await waitFor(() => engine.reconciler.activeJobs === 0, 'the abort');
    await engine.pass();

    expect(seen.signal?.reason).toBe(HighlightAbortReason.DELETE);
    await waitFor(() => !isAlive(seen.pid), 'the child to die');
    expect(engine.deletion.purgeJob).toHaveBeenCalledWith(expect.objectContaining({ jobId }));
    expect(await prisma.orm.public.HighlightJob.where({ id: jobId }).first()).toBeNull();
  });

  it('cancels a job that waits for a retry at once, even while the feature is off', async () => {
    const engine = build();
    engine.config.killSwitch = true;
    const jobId = await seedJob(prisma, {
      status: 'CANCELLING',
      resumeAt: new Date(Date.now() + 600_000),
    });

    await engine.pass();

    expect((await readJob(prisma, jobId)).status).toBe('CANCELLED');
  });

  it('backs off a failing deletion without ever marking it poison', async () => {
    const engine = build();
    engine.deletion.purgeJob.mockRejectedValue(new Error('disk busy'));
    const jobId = await seedJob(prisma, { status: 'DELETING', staleClaims: 20 });

    await engine.pass();
    await engine.pass();

    const job = await readJob(prisma, jobId);
    expect(engine.deletion.purgeJob).toHaveBeenCalledTimes(1);
    expect(job).toMatchObject({ status: 'DELETING', leaseOwner: null });
    expect(job.leaseExpiresAt!.getTime()).toBeGreaterThan(Date.now() + 5000);
  });

  it('never lets a pause overwrite a cancel that arrived first', async () => {
    const engine = build();
    const jobId = await seedJob(prisma);
    const row = await claim(engine, 'me');
    await prisma.orm.public.HighlightJob.where({ id: jobId }).updateAndCount({
      status: 'CANCELLING',
    });

    await expect(
      engine.lifecycle.pause(
        { jobId, generation: row!.generation, owner: 'me' },
        'CREDITS' as never,
      ),
    ).rejects.toBeInstanceOf(HighlightLeaseLostError);
    expect((await readJob(prisma, jobId)).status).toBe('CANCELLING');
  });
});

describe('shutdown', () => {
  it('kills the child and hands the job back unharmed for the next worker', async () => {
    const { seen, handler } = childUnit();
    const engine = build({ handlers: { [HighlightStage.ACQUIRE]: handler } });
    const jobId = await seedJob(prisma);
    await engine.reconciler.tick();
    await waitFor(() => seen.pid > 0, 'the child to start');

    await engine.reconciler.onModuleDestroy();

    expect(seen.signal?.reason).toBe(HighlightAbortReason.SHUTDOWN);
    await waitFor(() => !isAlive(seen.pid), 'the child to die');
    expect(await readJob(prisma, jobId)).toMatchObject({
      status: 'RUNNING',
      leaseOwner: null,
      staleClaims: 0,
      resumeAt: null,
    });
    expect(await readUnits(prisma, jobId, HighlightStage.ACQUIRE)).toMatchObject([
      { status: 'PENDING', attempts: 0 },
    ]);
    await engine.reconciler.tick();
    expect(engine.reconciler.activeJobs).toBe(0);

    const next = build();
    await next.pass();
    expect((await readJob(prisma, jobId)).status).toBe('COMPLETED');
  });

  it('stops waiting for a handler that ignores the abort, and fences what it does later', async () => {
    const stubborn = stubbornUnit();
    const engine = build({
      handlers: {
        [HighlightStage.PREFLIGHT]: { runUnit: stubborn.runUnit, persist: stubborn.persist },
      },
    });
    const jobId = await seedJob(prisma);
    await engine.reconciler.tick();
    await waitFor(() => stubborn.runUnit.mock.calls.length === 1, 'the unit to start');
    const started = Date.now();

    await engine.reconciler.onModuleDestroy();

    expect(Date.now() - started).toBeLessThan(2000);
    expect(await readJob(prisma, jobId)).toMatchObject({ leaseOwner: null, generation: 2 });
    stubborn.finish();
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(stubborn.persist).not.toHaveBeenCalled();
    expect(await readUnits(prisma, jobId, HighlightStage.PREFLIGHT)).toMatchObject([
      { status: 'PENDING', attempts: 0, result: null },
    ]);
  });
});

describe('the feature gate', () => {
  it.each([
    ['the kill switch', (engine: Engine) => (engine.config.killSwitch = true)],
    ['featureEnabled false', (engine: Engine) => (engine.config.featureEnabled = false)],
    [
      'an unreadable policy',
      (engine: Engine) => engine.policy.active.mockRejectedValue(new Error('invalid')),
    ],
  ])('claims no work with %s', async (_name, close) => {
    const engine = build();
    close(engine);
    const jobId = await seedJob(prisma);

    await engine.pass();

    expect(await readJob(prisma, jobId)).toMatchObject({ status: 'QUEUED', generation: 0 });
  });

  it('stops a running job, keeps it, and resumes it when the feature is back', async () => {
    const { seen, handler } = childUnit();
    const runUnit = vi.fn(handler.runUnit);
    const engine = build({ handlers: { [HighlightStage.ACQUIRE]: { runUnit } } });
    const jobId = await seedJob(prisma);
    await engine.reconciler.tick();
    await waitFor(() => seen.pid > 0, 'the child to start');

    engine.config.killSwitch = true;
    await engine.pass();

    expect(seen.signal?.reason).toBe(HighlightAbortReason.HELD);
    await waitFor(() => !isAlive(seen.pid), 'the child to die');
    expect(await readJob(prisma, jobId)).toMatchObject({
      status: 'RUNNING',
      leaseOwner: null,
      staleClaims: 0,
    });

    engine.config.killSwitch = false;
    runUnit.mockResolvedValue(done());
    await engine.pass();
    expect((await readJob(prisma, jobId)).status).toBe('COMPLETED');
  });

  it('runs at most workerSlots jobs at once, but still cancels', async () => {
    const stubborn = stubbornUnit();
    const engine = build({
      handlers: { [HighlightStage.PREFLIGHT]: { runUnit: stubborn.runUnit } },
    });
    await seedJob(prisma, { queuedAt: new Date(Date.now() - 1000) });
    const waiting = await seedJob(prisma);
    const cancelled = await seedJob(prisma, { status: 'CANCELLING' });

    await engine.reconciler.tick();
    await engine.reconciler.tick();

    await waitFor(
      async () => (await readJob(prisma, cancelled)).status === 'CANCELLED',
      'the cancel',
    );
    expect(await readJob(prisma, waiting)).toMatchObject({ status: 'QUEUED', generation: 0 });
    stubborn.finish();
  });
});

describe('poison jobs', () => {
  it('fails a unit whose worker died on every attempt', async () => {
    const stubborn = stubbornUnit();
    const jobId = await seedJob(prisma);
    for (let death = 0; death < 3; death += 1) {
      const doomed = build({
        // Never beats, as if the whole process had frozen or died.
        timings: { heartbeatMs: 3_600_000, leaseMs: 7_200_000, shutdownGraceMs: 0 },
        handlers: { [HighlightStage.ACQUIRE]: { runUnit: stubborn.runUnit } },
      });
      await doomed.reconciler.tick();
      await waitFor(() => stubborn.runUnit.mock.calls.length === death + 1, 'the unit to start');
      await expireLease(prisma, jobId);
      engines.splice(engines.indexOf(doomed), 1);
    }
    const runUnit = vi.fn(async () => done());
    const survivor = build({ handlers: { [HighlightStage.ACQUIRE]: { runUnit } } });

    await survivor.pass();

    expect(runUnit).not.toHaveBeenCalled();
    expect(await readJob(prisma, jobId)).toMatchObject({
      status: 'FAILED',
      failureCode: 'HIGHLIGHT_POISON',
    });
    stubborn.finish();
  });

  it('fails a job claimed more than 5 times without one committed write', async () => {
    const engine = build();
    const jobId = await seedJob(prisma);
    for (let death = 0; death < 5; death += 1) {
      await claim(engine, `dead-${String(death)}`);
      await expireLease(prisma, jobId);
    }

    await engine.pass();

    expect(await readJob(prisma, jobId)).toMatchObject({
      status: 'FAILED',
      failureCode: 'HIGHLIGHT_POISON',
      leaseOwner: null,
    });
  });

  it('counts a plan that always throws, with a backoff between claims', async () => {
    const plan = vi.fn(async () => {
      throw new Error('boom');
    });
    const engine = build({ handlers: { [HighlightStage.PREFLIGHT]: { plan } } });
    const jobId = await seedJob(prisma);

    for (let pass = 0; pass < 8; pass += 1) {
      await engine.pass();
      await makeDue(prisma, jobId);
    }

    expect(plan).toHaveBeenCalledTimes(5);
    expect((await readJob(prisma, jobId)).failureCode).toBe('HIGHLIGHT_POISON');
  });

  it('does not count clean hand-backs, however many', async () => {
    const engine = build();
    const jobId = await seedJob(prisma);

    for (let restart = 0; restart < 9; restart += 1) {
      const row = await claim(engine, 'deploy');
      await engine.leases.release(
        { jobId, generation: row!.generation, owner: 'deploy' },
        { clean: true },
      );
    }

    expect((await readJob(prisma, jobId)).staleClaims).toBe(0);
  });
});
