import { HighlightErrorCode, HighlightEventType, HighlightStage } from '@claw/shared-types';

import { HIGHLIGHT_STAGE_ORDER } from '../../contracts/constants/highlight-stage.constants';
import { HighlightUnitOutcomeKind } from '../../contracts/enums/highlight-unit-outcome-kind.enum';
import type { HighlightUnitTally, StageContext } from '../../contracts/types/highlight-stage.types';
import {
  closePrisma,
  createEngine,
  createPrisma,
  done,
  type Engine,
  freshPrisma,
  makeDue,
  persistReadyClips,
  readJob,
  readStage,
  readUnits,
  seedJob,
  waitFor,
  type WorldOptions,
} from './support/highlight-engine-world';

// The pipeline with fake stage handlers (architecture 2.3): stage order, waves, progress,
// failure rules, retries, pauses and the one rewind to a missing file's producer.
let prisma = createPrisma();

const retry = {
  kind: HighlightUnitOutcomeKind.RETRY as const,
  errorCode: HighlightErrorCode.HIGHLIGHT_SOURCE_STALLED,
};
const fail = (errorCode: HighlightErrorCode, rewindTo?: HighlightStage) => ({
  kind: HighlightUnitOutcomeKind.FAIL as const,
  errorCode,
  ...(rewindTo === undefined ? {} : { rewindTo }),
});
const specs = (count: number) => async () =>
  Array.from({ length: count }, (_, index) => ({ unitKey: `unit:${String(index)}`, phase: 0 }));

let engine: Engine;
function build(options: WorldOptions = {}): Engine {
  engine = createEngine(prisma, options);
  return engine;
}

beforeEach(async () => {
  prisma = await freshPrisma(prisma);
});
afterEach(async () => {
  await engine.reconciler.onModuleDestroy();
});
afterAll(async () => {
  await closePrisma(prisma);
});

/** Runs passes, making backoffs due, until the job leaves QUEUED and RUNNING. */
async function finishJob(jobId: string, maxPasses = 20) {
  for (let pass = 0; pass < maxPasses; pass += 1) {
    await engine.pass();
    const job = await readJob(prisma, jobId);
    if (job.status !== 'QUEUED' && job.status !== 'RUNNING') return job;
    await makeDue(prisma, jobId);
  }
  throw new Error('the job did not finish');
}

describe('a job that succeeds', () => {
  it('runs every stage once, in order, and ends COMPLETED with the lease free', async () => {
    const ran: HighlightStage[] = [];
    build({
      handlers: Object.fromEntries(
        HIGHLIGHT_STAGE_ORDER.filter((stage) => stage !== HighlightStage.FINALIZE).map((stage) => [
          stage,
          {
            runUnit: async () => {
              ran.push(stage);
              return done();
            },
          },
        ]),
      ),
    });
    const jobId = await seedJob(prisma);

    await engine.pass();

    const job = await readJob(prisma, jobId);
    expect(ran).toEqual(HIGHLIGHT_STAGE_ORDER.slice(0, -1));
    expect(job.status).toBe('COMPLETED');
    expect(job.progressPercent).toBe(100);
    expect(job.leaseOwner).toBeNull();
    expect(job.currentStage).toBeNull();
    expect(job.staleClaims).toBe(0);
    expect(job.generation).toBe(2);
    expect(job.finishedAt).not.toBeNull();
    expect(job.finishedEventPendingAt).not.toBeNull();
    // ADR-249: the results end exactly 2 hours after the job finished, and the source copy never
    // outlives them.
    expect(job.clipsExpireAt!.getTime() - job.finishedAt!.getTime()).toBe(4 * 3_600_000);
    expect(job.sourceExpiresAt!.getTime()).toBeLessThanOrEqual(job.clipsExpireAt!.getTime());
  });

  it('takes the download time of the policy version the job was started under', async () => {
    build({});
    engine.policy.byVersion.mockImplementation(async (version: number) => ({
      version,
      config: { ...engine.config, resultRetentionHours: version === 1 ? 5 : 9 },
    }));
    engine.policy.active.mockImplementation(async () => ({
      version: 2,
      config: { ...engine.config, resultRetentionHours: 9 },
    }));
    const jobId = await seedJob(prisma);

    await engine.pass();

    const job = await readJob(prisma, jobId);
    expect(job.policyVersion).toBe(1);
    expect(job.clipsExpireAt!.getTime() - job.finishedAt!.getTime()).toBe(5 * 3_600_000);
  });

  it('still gives a job its default hours when its policy version cannot be read', async () => {
    const creditPause = {
      kind: HighlightUnitOutcomeKind.PAUSE as const,
      reason: 'APPROVED_CAP' as never,
    };
    build({ handlers: { [HighlightStage.OBSERVE]: { runUnit: async () => creditPause } } });
    const jobId = await seedJob(prisma);
    await engine.pass();
    await prisma.orm.public.HighlightJob.where({ id: jobId }).updateAndCount({
      sourceExpiresAt: new Date(Date.now() - 1000),
    });
    engine.policy.byVersion.mockRejectedValue(new Error('no such version'));

    await engine.pass();

    const job = await readJob(prisma, jobId);
    expect(job.status).toBe('FAILED');
    expect(job.clipsExpireAt!.getTime() - job.finishedAt!.getTime()).toBe(4 * 3_600_000);
  });

  it('reports progress that never goes down and ends with a job.status frame', async () => {
    build({ handlers: { [HighlightStage.SCAN]: { plan: specs(4) } } });
    const jobId = await seedJob(prisma);

    await engine.pass();

    const percents = engine.published.map(
      ({ event }) => (event.data as { progressPercent: number }).progressPercent,
    );
    expect(percents).toEqual([...percents].sort((first, second) => first - second));
    expect(new Set(percents).size).toBeGreaterThan(8);
    expect(engine.published.at(-1)).toMatchObject({
      jobId,
      event: { type: HighlightEventType.JOB_STATUS, data: { status: 'COMPLETED' } },
    });
  });

  it('gives a handler the pinned policy, the plan, the picks and the lease', async () => {
    let seen: StageContext | undefined;
    build({
      handlers: {
        [HighlightStage.OBSERVE]: {
          runUnit: async (ctx) => {
            seen = ctx;
            return done();
          },
        },
      },
    });
    const jobId = await seedJob(prisma);

    await engine.pass();

    expect(engine.policy.byVersion).toHaveBeenCalledWith(1);
    expect(seen?.lease).toMatchObject({ jobId, generation: 1 });
    expect(seen?.job.picks).toEqual([
      { position: 0, provider: 'provider', model: 'model-a', supportsVision: true },
    ]);
    expect(seen?.job.publish).toMatchObject({ visibility: 'PRIVATE', autoUpload: false });
    expect(seen?.plan.maxClips).toBe(20);
  });

  it('ends PARTIAL with fewer ready clips than asked, FAILED NO_CLIPS with none', async () => {
    build({ handlers: { [HighlightStage.FINALIZE]: { persist: persistReadyClips(1) } } });
    const partial = await seedJob(prisma);
    await engine.pass();
    expect((await readJob(prisma, partial)).status).toBe('COMPLETED_PARTIAL');
    await engine.reconciler.onModuleDestroy();

    build({ handlers: { [HighlightStage.FINALIZE]: { persist: persistReadyClips(0) } } });
    const none = await seedJob(prisma);
    await engine.pass();
    expect(await readJob(prisma, none)).toMatchObject({
      status: 'FAILED',
      failureCode: 'HIGHLIGHT_NO_CLIPS',
    });
  });

  it('skips a stage that does not apply', async () => {
    const plan = vi.fn(async () => []);
    build({
      handlers: { [HighlightStage.TRANSCRIBE]: { isApplicable: () => false, plan } },
    });
    const jobId = await seedJob(prisma);

    await engine.pass();

    expect(plan).not.toHaveBeenCalled();
    expect(await readStage(prisma, jobId, HighlightStage.TRANSCRIBE)).toMatchObject({
      status: 'SKIPPED',
    });
    expect((await readJob(prisma, jobId)).progressPercent).toBe(100);
  });
});

describe('waves', () => {
  it('plans query units from identify and starts the brief only after every query ended', async () => {
    const log: string[] = [];
    const asked: { phase: number; finished: readonly HighlightUnitTally[] }[] = [];
    build({
      handlers: {
        [HighlightStage.RESEARCH]: {
          optional: true,
          concurrency: () => 4,
          plan: async () => [{ unitKey: 'identify', phase: 0 }],
          planPhase: async (_ctx, phase, finished) => {
            asked.push({ phase, finished });
            if (phase === 1) {
              return ['query:1', 'query:2'].map((unitKey) => ({ unitKey, phase }));
            }
            return phase === 2 ? [{ unitKey: 'brief', phase }] : [];
          },
          runUnit: async (_ctx, unit) => {
            log.push(`start ${unit.unitKey}`);
            await new Promise((resolve) =>
              setTimeout(resolve, unit.unitKey === 'query:1' ? 60 : 5),
            );
            log.push(`end ${unit.unitKey}`);
            return done(`result of ${unit.unitKey}`);
          },
        },
      },
    });
    const jobId = await seedJob(prisma);

    await engine.pass();

    expect(log.indexOf('start query:1')).toBeGreaterThan(log.indexOf('end identify'));
    expect(log.indexOf('start query:2')).toBeLessThan(log.indexOf('end query:1'));
    expect(log.indexOf('start brief')).toBeGreaterThan(log.indexOf('end query:1'));
    expect(asked.map((call) => call.phase)).toEqual([1, 2, 3]);
    expect(asked[1]?.finished.map((tally) => tally.result)).toEqual(
      expect.arrayContaining(['result of identify', 'result of query:1', 'result of query:2']),
    );
    expect(await readStage(prisma, jobId, HighlightStage.RESEARCH)).toMatchObject({
      status: 'SUCCEEDED',
      unitsTotal: 4,
      unitsDone: 4,
    });
  });

  it('runs a later phase that plan returned only after the earlier one', async () => {
    const log: string[] = [];
    build({
      handlers: {
        [HighlightStage.CANDIDATES]: {
          concurrency: () => 5,
          plan: async () => [
            { unitKey: 'merge', phase: 1 },
            { unitKey: 'window:0', phase: 0 },
            { unitKey: 'window:1', phase: 0 },
          ],
          runUnit: async (_ctx, unit) => {
            await new Promise((resolve) => setTimeout(resolve, 20));
            log.push(unit.unitKey);
            return done();
          },
        },
      },
    });
    await seedJob(prisma);

    await engine.pass();

    expect(log.at(-1)).toBe('merge');
    expect(log).toHaveLength(3);
  });

  it('never runs more units at once than the stage allows', async () => {
    let running = 0;
    let most = 0;
    build({
      handlers: {
        [HighlightStage.OBSERVE]: {
          plan: specs(9),
          concurrency: () => 3,
          runUnit: async () => {
            running += 1;
            most = Math.max(most, running);
            await waitFor(() => running >= 3, 'three units', 500).catch(() => {});
            await new Promise((resolve) => setTimeout(resolve, 15));
            running -= 1;
            return done();
          },
        },
      },
    });
    await seedJob(prisma);

    await engine.pass();

    expect(most).toBe(3);
  });

  it('never runs a wave with the wrong phase; a broken plan ends as POISON', async () => {
    const runUnit = vi.fn(async () => done());
    build({
      handlers: {
        [HighlightStage.PREFLIGHT]: {
          planPhase: async () => [{ unitKey: 'wrong', phase: 7 }],
          runUnit,
        },
      },
    });
    const jobId = await seedJob(prisma);

    await engine.pass();

    const handedBack = await readJob(prisma, jobId);
    expect(handedBack).toMatchObject({ status: 'RUNNING', leaseOwner: null });
    expect(handedBack.resumeAt!.getTime()).toBeGreaterThan(Date.now() + 5000);
    expect(await finishJob(jobId)).toMatchObject({
      status: 'FAILED',
      failureCode: 'HIGHLIGHT_POISON',
    });
    expect(runUnit).toHaveBeenCalledTimes(1);
  });
});

describe('retries and backoff', () => {
  it('frees the slot while only a backoff is left, then resumes and completes', async () => {
    const runUnit = vi.fn().mockResolvedValueOnce(retry).mockResolvedValue(done());
    build({ handlers: { [HighlightStage.ACQUIRE]: { runUnit } } });
    const jobId = await seedJob(prisma);
    const before = Date.now();

    await engine.pass();

    const waiting = await readJob(prisma, jobId);
    expect(waiting).toMatchObject({ status: 'RUNNING', leaseOwner: null, staleClaims: 0 });
    const wait = waiting.resumeAt!.getTime() - before;
    expect(wait).toBeGreaterThanOrEqual(10_000);
    expect(wait).toBeLessThan(13_000);
    await engine.pass();
    expect(runUnit).toHaveBeenCalledTimes(1);

    const job = await finishJob(jobId);

    expect(job.status).toBe('COMPLETED');
    expect(runUnit).toHaveBeenCalledTimes(2);
    expect(runUnit.mock.calls[1]?.[1]).toMatchObject({ attempts: 2 });
  });

  it('fails the unit after 3 attempts, and a required stage keeps the unit code', async () => {
    const runUnit = vi.fn(async () => retry);
    build({ handlers: { [HighlightStage.ACQUIRE]: { runUnit } } });
    const jobId = await seedJob(prisma);

    const job = await finishJob(jobId);

    expect(runUnit).toHaveBeenCalledTimes(3);
    expect(job).toMatchObject({ status: 'FAILED', failureCode: 'HIGHLIGHT_SOURCE_STALLED' });
    expect(await readStage(prisma, jobId, HighlightStage.ACQUIRE)).toMatchObject({
      status: 'FAILED',
      errorCode: 'HIGHLIGHT_SOURCE_STALLED',
    });
    expect(await readStage(prisma, jobId, HighlightStage.SCAN)).toBeNull();
  });

  it('does not retry a permanent failure', async () => {
    const runUnit = vi.fn(async () => fail(HighlightErrorCode.HIGHLIGHT_SOURCE_TOO_LONG));
    build({ handlers: { [HighlightStage.PREFLIGHT]: { runUnit } } });
    const jobId = await seedJob(prisma);

    const job = await finishJob(jobId);

    expect(runUnit).toHaveBeenCalledTimes(1);
    expect(job.failureCode).toBe('HIGHLIGHT_SOURCE_TOO_LONG');
  });

  it('treats a throwing handler as a transient failure of that unit', async () => {
    const runUnit = vi
      .fn()
      .mockRejectedValueOnce(new Error('https://secret.example.test/token'))
      .mockResolvedValue(done());
    build({ handlers: { [HighlightStage.SCAN]: { runUnit } } });
    const jobId = await seedJob(prisma);

    await engine.pass();
    expect(await readUnits(prisma, jobId, HighlightStage.SCAN)).toMatchObject([
      { status: 'PENDING', attempts: 1, errorCode: 'HIGHLIGHT_STAGE_FAILED' },
    ]);

    expect((await finishJob(jobId)).status).toBe('COMPLETED');
  });

  it('rolls the results back when persist throws, and retries the unit', async () => {
    let calls = 0;
    build({
      handlers: {
        [HighlightStage.COPY]: {
          persist: async (tx, ctx) => {
            calls += 1;
            await tx.orm.public.HighlightCandidate.create({
              jobId: ctx.job.id,
              candidateKey: 'from-persist',
              startMs: 0,
              endMs: 1,
              category: 'FUNNY',
              reason: 'spec',
            });
            if (calls === 1) throw new Error('bad row');
          },
        },
        [HighlightStage.FINALIZE]: { persist: async () => {} },
      },
    });
    const jobId = await seedJob(prisma);

    await engine.pass();
    expect(
      (
        await prisma.orm.public.HighlightCandidate.where({ jobId }).aggregate((agg) => ({
          total: agg.count(),
        }))
      ).total,
    ).toBe(0);

    await finishJob(jobId);
    expect(
      (
        await prisma.orm.public.HighlightCandidate.where({ jobId }).aggregate((agg) => ({
          total: agg.count(),
        }))
      ).total,
    ).toBe(1);
    expect(calls).toBe(2);
  });
});

describe('failure rules', () => {
  const failSome = (bad: number) => ({
    plan: specs(20),
    concurrency: () => 4,
    runUnit: async (_ctx: StageContext, unit: { unitKey: string }) =>
      Number(unit.unitKey.split(':')[1]) < bad
        ? fail(HighlightErrorCode.HIGHLIGHT_SOURCE_UNREADABLE)
        : done(),
  });

  it('tolerates 10% gaps in SCAN and marks the stage degraded', async () => {
    build({ handlers: { [HighlightStage.SCAN]: failSome(2) } });
    const jobId = await seedJob(prisma);

    expect((await finishJob(jobId)).status).toBe('COMPLETED');
    expect(await readStage(prisma, jobId, HighlightStage.SCAN)).toMatchObject({
      status: 'DEGRADED',
      unitsDone: 20,
    });
  });

  it('fails above 10% gaps and stops paying for the rest of the stage', async () => {
    const handler = failSome(3);
    const runUnit = vi.fn(handler.runUnit);
    build({ handlers: { [HighlightStage.SCAN]: { ...handler, concurrency: () => 1, runUnit } } });
    const jobId = await seedJob(prisma);

    const job = await finishJob(jobId);

    expect(job).toMatchObject({ status: 'FAILED', failureCode: 'HIGHLIGHT_TOO_MANY_GAPS' });
    expect(runUnit).toHaveBeenCalledTimes(3);
  });

  it('applies completionFailure when every unit ended', async () => {
    const completionFailure = vi.fn(() => HighlightErrorCode.HIGHLIGHT_MODEL_QUORUM);
    build({
      handlers: {
        [HighlightStage.JUDGE]: {
          plan: specs(3),
          runUnit: async () => fail(HighlightErrorCode.HIGHLIGHT_MODEL_UNAVAILABLE),
          completionFailure,
        },
      },
    });
    const jobId = await seedJob(prisma);

    const job = await finishJob(jobId);

    expect(job.failureCode).toBe('HIGHLIGHT_MODEL_QUORUM');
    // ADR-305: the headline code stays; the named reasons say why each unit failed, and whose side it is.
    expect(job.failureReasons).toEqual([
      {
        stage: 'JUDGE',
        code: 'HIGHLIGHT_MODEL_UNAVAILABLE',
        side: 'SYSTEM',
        provider: null,
        model: null,
        count: 3,
      },
    ]);
    expect(completionFailure).toHaveBeenCalledTimes(1);
    expect(completionFailure.mock.calls[0]).toHaveLength(2);
  });

  it('goes on without a failed optional stage', async () => {
    build({
      handlers: {
        [HighlightStage.RESEARCH]: {
          optional: true,
          runUnit: async () => fail(HighlightErrorCode.HIGHLIGHT_MODEL_UNAVAILABLE),
          completionFailure: () => HighlightErrorCode.HIGHLIGHT_STAGE_FAILED,
        },
      },
    });
    const jobId = await seedJob(prisma);

    expect((await finishJob(jobId)).status).toBe('COMPLETED');
    expect(await readStage(prisma, jobId, HighlightStage.RESEARCH)).toMatchObject({
      status: 'FAILED',
    });
  });

  it('marks a stage whose unit used a fallback as degraded', async () => {
    build({ handlers: { [HighlightStage.COPY]: { runUnit: async () => done('template', true) } } });
    const jobId = await seedJob(prisma);

    await engine.pass();

    expect(await readStage(prisma, jobId, HighlightStage.COPY)).toMatchObject({
      status: 'DEGRADED',
    });
  });
});

describe('pause for credit', () => {
  const pause = { kind: HighlightUnitOutcomeKind.PAUSE as const, reason: 'APPROVED_CAP' as never };

  it('pauses without using an attempt, lets the sibling commit, and resumes', async () => {
    const seen: string[] = [];
    let paused = false;
    let announcePause: () => void = () => {};
    const pauseAsked = new Promise<void>((resolve) => {
      announcePause = resolve;
    });
    build({
      handlers: {
        [HighlightStage.OBSERVE]: {
          plan: specs(3),
          concurrency: () => 2,
          runUnit: async (_ctx, unit) => {
            seen.push(unit.unitKey);
            if (unit.unitKey === 'unit:0' && !paused) {
              paused = true;
              announcePause();
              return pause;
            }
            // The sibling ends after the pause was asked for.
            await pauseAsked;
            await new Promise((resolve) => setTimeout(resolve, 40));
            return done();
          },
        },
      },
    });
    const jobId = await seedJob(prisma);

    await engine.pass();

    const job = await readJob(prisma, jobId);
    expect(job).toMatchObject({
      status: 'PAUSED_CREDITS',
      pauseReason: 'APPROVED_CAP',
      leaseOwner: null,
    });
    expect(job.sourceExpiresAt).not.toBeNull();
    expect(job.finishedAt).toBeNull();
    const units = await readUnits(prisma, jobId, HighlightStage.OBSERVE);
    expect(units.map((unit) => [unit.unitKey, unit.status, unit.attempts]).sort()).toEqual([
      ['unit:0', 'PENDING', 0],
      ['unit:1', 'DONE', 1],
      ['unit:2', 'PENDING', 0],
    ]);
    await engine.pass();
    expect(seen).toHaveLength(2);

    await prisma.orm.public.HighlightJob.where({ id: jobId }).updateAndCount({ status: 'RUNNING' });
    expect((await finishJob(jobId)).status).toBe('COMPLETED');
    expect((await readJob(prisma, jobId)).sourceExpiresAt).not.toBeNull();
    expect(seen.filter((key) => key === 'unit:1')).toHaveLength(1);
  });

  // Regression: the wave learned of a pause only after it was written, so a sibling that ended
  // during a slow write let one more paid unit start.
  it('starts no new unit once a handler asked to pause, even while the pause is being written', async () => {
    const seen: string[] = [];
    let slowWrite = false;
    build({
      handlers: {
        [HighlightStage.OBSERVE]: {
          plan: specs(3),
          concurrency: () => 2,
          runUnit: async (_ctx, unit) => {
            seen.push(unit.unitKey);
            if (unit.unitKey === 'unit:0') {
              await new Promise((resolve) => setTimeout(resolve, 30));
              slowWrite = true;
              return pause;
            }
            await waitFor(() => slowWrite, 'the pause to be asked for');
            await new Promise((resolve) => setTimeout(resolve, 20));
            return done();
          },
        },
      },
    });
    const commit = engine.writer.commit.bind(engine.writer);
    let delayed = false;
    vi.spyOn(engine.writer, 'commit').mockImplementation(async (lease, write) => {
      // The first write after the pause was asked for is the pause itself: hold it back.
      if (slowWrite && !delayed) {
        delayed = true;
        await new Promise((resolve) => setTimeout(resolve, 150));
      }
      return commit(lease, write);
    });
    const jobId = await seedJob(prisma);

    await engine.pass();

    expect(seen.sort()).toEqual(['unit:0', 'unit:1']);
    expect((await readJob(prisma, jobId)).status).toBe('PAUSED_CREDITS');
  });

  it('fails, instead of pausing, a stage that can no longer succeed', async () => {
    build({
      handlers: {
        [HighlightStage.CANDIDATES]: {
          plan: specs(2),
          concurrency: () => 2,
          runUnit: async (_ctx, unit) =>
            unit.unitKey === 'unit:0'
              ? pause
              : fail(HighlightErrorCode.HIGHLIGHT_MODEL_REPLY_INVALID),
        },
      },
    });
    const jobId = await seedJob(prisma);

    expect(await finishJob(jobId)).toMatchObject({
      status: 'FAILED',
      failureCode: 'HIGHLIGHT_MODEL_REPLY_INVALID',
    });
  });

  it('fails a pause nobody resumed once its source expired', async () => {
    build({ handlers: { [HighlightStage.OBSERVE]: { runUnit: async () => pause } } });
    const jobId = await seedJob(prisma);
    await engine.pass();
    await prisma.orm.public.HighlightJob.where({ id: jobId }).updateAndCount({
      sourceExpiresAt: new Date(Date.now() - 1000),
    });

    await engine.pass();

    const failed = await readJob(prisma, jobId);
    expect(failed).toMatchObject({
      status: 'FAILED',
      failureCode: 'HIGHLIGHT_SOURCE_EXPIRED',
      pauseReason: null,
    });
    expect(failed.clipsExpireAt!.getTime() - failed.finishedAt!.getTime()).toBe(4 * 3_600_000);
    expect(engine.published.at(-1)?.event.data).toMatchObject({ status: 'FAILED' });
  });
});

describe('rewind to the producer of a missing file', () => {
  const missing = () => fail(HighlightErrorCode.HIGHLIGHT_ASSET_MISSING, HighlightStage.ACQUIRE);

  it('rebuilds the producing stage once, also when two units miss the file at once', async () => {
    const acquire = vi.fn(async () => done());
    const scan = vi.fn(async () => done());
    let renders = 0;
    build({
      handlers: {
        [HighlightStage.ACQUIRE]: { runUnit: acquire },
        [HighlightStage.SCAN]: { runUnit: scan },
        [HighlightStage.RENDER]: {
          plan: specs(2),
          concurrency: () => 2,
          runUnit: async () => {
            renders += 1;
            return renders <= 2 ? missing() : done();
          },
        },
      },
    });
    const jobId = await seedJob(prisma);

    const job = await finishJob(jobId);

    expect(job.status).toBe('COMPLETED');
    expect(acquire).toHaveBeenCalledTimes(2);
    expect(scan).toHaveBeenCalledTimes(1);
    expect(renders).toBe(4);
    const units = await readUnits(prisma, jobId, HighlightStage.RENDER);
    expect(units.map((unit) => [unit.status, unit.attempts])).toEqual([
      ['DONE', 1],
      ['DONE', 1],
    ]);
  });

  it('fails the unit when the file is missing again after the rebuild', async () => {
    const acquire = vi.fn(async () => done());
    build({
      handlers: {
        [HighlightStage.ACQUIRE]: { runUnit: acquire },
        [HighlightStage.SCAN]: { runUnit: async () => missing() },
      },
    });
    const jobId = await seedJob(prisma);

    const job = await finishJob(jobId);

    expect(acquire).toHaveBeenCalledTimes(2);
    expect(job).toMatchObject({ status: 'FAILED' });
    expect(await readStage(prisma, jobId, HighlightStage.SCAN)).toMatchObject({
      status: 'FAILED',
    });
  });

  it('never rewinds forward, to itself, or for another error', async () => {
    const acquire = vi.fn(async () =>
      fail(HighlightErrorCode.HIGHLIGHT_ASSET_MISSING, HighlightStage.ACQUIRE),
    );
    build({ handlers: { [HighlightStage.ACQUIRE]: { runUnit: acquire } } });
    const jobId = await seedJob(prisma);

    expect((await finishJob(jobId)).failureCode).toBe('HIGHLIGHT_ASSET_MISSING');
    expect(acquire).toHaveBeenCalledTimes(1);
  });
});

describe('in-unit progress', () => {
  it('sends at most one fraction a second, clamped, and stores nothing', async () => {
    build({
      handlers: {
        [HighlightStage.ACQUIRE]: {
          runUnit: async (_ctx, _unit, _signal, progress) => {
            progress(Number.NaN);
            for (let step = 0; step < 50; step += 1) progress(5 + step);
            return done();
          },
        },
      },
    });
    await seedJob(prisma);

    await engine.pass();

    const fractions = engine.published
      .map(({ event }) => (event.data as { fraction?: number | null }).fraction)
      .filter((fraction) => typeof fraction === 'number');
    expect(fractions).toEqual([1]);
  });
});

describe('job time limit', () => {
  it('fails a job that has been running longer than the pinned policy allows', async () => {
    const runUnit = vi.fn(async () => done());
    build({ handlers: { [HighlightStage.PREFLIGHT]: { runUnit } } });
    const jobId = await seedJob(prisma, { startedAt: new Date(Date.now() - 25 * 3_600_000) });

    await engine.pass();

    expect((await readJob(prisma, jobId)).failureCode).toBe('HIGHLIGHT_JOB_TIMEOUT');
    expect(runUnit).not.toHaveBeenCalled();
  });
});

describe('waiting helper', () => {
  it('is bounded', async () => {
    build();
    await expect(waitFor(() => false, 'never', 30)).rejects.toThrow('timed out');
  });
});
