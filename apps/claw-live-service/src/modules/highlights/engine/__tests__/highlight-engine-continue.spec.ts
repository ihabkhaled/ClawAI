import { HighlightErrorCode, HighlightStage } from '@claw/shared-types';

import { HighlightUnitOutcomeKind } from '../../contracts/enums/highlight-unit-outcome-kind.enum';
import { HighlightJobContinueRepository } from '../../jobs/repositories/highlight-job-continue.repository';
import {
  closePrisma,
  createEngine,
  createPrisma,
  done,
  type Engine,
  freshPrisma,
  makeDue,
  readJob,
  readStage,
  readUnits,
  seedJob,
} from './support/highlight-engine-world';

// A failed job that is continued (ADR-270 amendment) is a job the engine claims again: only the
// units that did not finish run, a stage that passed is not run again, and a file the retention
// sweep removed meanwhile is rebuilt by the one rewind to its producer.
let prisma = createPrisma();
let engine: Engine;

const USER = 'user-1';
const chunks = async () =>
  ['chunk:0', 'chunk:1', 'chunk:2'].map((unitKey) => ({ unitKey, phase: 0 }));
const missing = (rewindTo: HighlightStage) => ({
  kind: HighlightUnitOutcomeKind.FAIL as const,
  errorCode: HighlightErrorCode.HIGHLIGHT_ASSET_MISSING,
  rewindTo,
});

beforeEach(async () => {
  prisma = await freshPrisma(prisma);
});
afterEach(async () => {
  await engine.reconciler.onModuleDestroy();
});
afterAll(async () => {
  await closePrisma(prisma);
});

/** What the API's continue route does to the rows, without its admission checks. */
async function continueJob(jobId: string): Promise<boolean> {
  return new HighlightJobContinueRepository(prisma, null as never).reopenRows(prisma, USER, jobId);
}

async function finishJob(jobId: string, maxPasses = 20) {
  for (let pass = 0; pass < maxPasses; pass += 1) {
    await engine.pass();
    const job = await readJob(prisma, jobId);
    if (job.status !== 'QUEUED' && job.status !== 'RUNNING') return job;
    await makeDue(prisma, jobId);
  }
  throw new Error('the job did not finish');
}

/** TRANSCRIBE: three chunks, the second one fails until `broken` is cleared. */
function pipeline() {
  const state = { broken: true, sourceKept: true, audioKept: true };
  const calls = { acquire: 0, scan: 0, transcribe: [] as string[] };
  engine = createEngine(prisma, {
    handlers: {
      [HighlightStage.ACQUIRE]: {
        runUnit: async () => {
          calls.acquire += 1;
          state.sourceKept = true;
          return done();
        },
      },
      [HighlightStage.SCAN]: {
        runUnit: async () => {
          calls.scan += 1;
          if (!state.sourceKept) return missing(HighlightStage.ACQUIRE);
          state.audioKept = true;
          return done();
        },
      },
      [HighlightStage.TRANSCRIBE]: {
        plan: chunks,
        runUnit: async (_ctx, unit) => {
          calls.transcribe.push(unit.unitKey);
          if (!state.audioKept) return missing(HighlightStage.SCAN);
          if (unit.unitKey === 'chunk:1' && state.broken) {
            return {
              kind: HighlightUnitOutcomeKind.FAIL as const,
              errorCode: HighlightErrorCode.HIGHLIGHT_MODEL_UNAVAILABLE,
            };
          }
          return done();
        },
      },
    },
  });
  return { state, calls };
}

async function failedJob() {
  const jobId = await seedJob(prisma, { resultsWipedAt: null });
  expect((await finishJob(jobId)).status).toBe('FAILED');
  return jobId;
}

describe('a continued job', () => {
  it('runs only the units that did not finish, and not a stage that passed', async () => {
    const { state, calls } = pipeline();
    const jobId = await failedJob();
    // chunk:2 never started: the stage already had too many failures.
    expect(calls.transcribe).toEqual(['chunk:0', 'chunk:1']);
    const charged = (await readJob(prisma, jobId)).chargedMicroUsd;
    state.broken = false;
    calls.transcribe.length = 0;

    expect(await continueJob(jobId)).toBe(true);
    const job = await finishJob(jobId);

    expect(job.status).toBe('COMPLETED');
    expect(job.failureCode).toBeNull();
    expect(job.chargedMicroUsd).toBe(charged);
    expect(calls.transcribe).toEqual(['chunk:1', 'chunk:2']);
    // ACQUIRE and SCAN passed: neither is planned or run again, and the source is not downloaded.
    expect(calls).toMatchObject({ acquire: 1, scan: 1 });
    const units = await readUnits(prisma, jobId, HighlightStage.TRANSCRIBE);
    expect(units.map((unit) => unit.status)).toEqual(['DONE', 'DONE', 'DONE']);
    expect(await readStage(prisma, jobId, HighlightStage.TRANSCRIBE)).toMatchObject({
      status: 'SUCCEEDED',
      errorCode: null,
    });
  });

  it('ends FAILED again with the same code when the unit still fails, and can be continued again', async () => {
    const { state, calls } = pipeline();
    const jobId = await failedJob();

    expect(await continueJob(jobId)).toBe(true);
    const again = await finishJob(jobId);

    expect(again.status).toBe('FAILED');
    expect(again.failureCode).toBe(HighlightErrorCode.HIGHLIGHT_TOO_MANY_GAPS);
    // chunk:0 is done and is not run again; chunk:2 never started.
    expect(calls.transcribe.slice(2)).toEqual(['chunk:1']);
    state.broken = false;
    expect(await continueJob(jobId)).toBe(true);
    expect((await finishJob(jobId)).status).toBe('COMPLETED');
  });

  it('does not change a job that is no longer failed', async () => {
    pipeline();
    const jobId = await failedJob();
    await prisma.orm.public.HighlightJob.where({ id: jobId }).updateAndCount({
      status: 'CANCELLED',
    });

    expect(await continueJob(jobId)).toBe(false);

    expect((await readJob(prisma, jobId)).status).toBe('CANCELLED');
    expect(
      (await readUnits(prisma, jobId, HighlightStage.TRANSCRIBE)).map((unit) => unit.status),
    ).toEqual(['DONE', 'FAILED', 'PENDING']);
  });
});

describe('a continued job whose files were removed by the retention sweep', () => {
  it('rewinds to the producers, down to ACQUIRE, and downloads the source again', async () => {
    const { state, calls } = pipeline();
    const jobId = await failedJob();
    state.broken = false;
    // The sweeper deleted the source, the audio and the frames of the ended job.
    state.sourceKept = false;
    state.audioKept = false;

    expect(await continueJob(jobId)).toBe(true);
    const job = await finishJob(jobId);

    expect(job.status).toBe('COMPLETED');
    expect(calls.acquire).toBe(2);
    expect(calls.scan).toBe(3);
  });

  it('gives the job one more rewind even when an earlier run already used it', async () => {
    const { state, calls } = pipeline();
    const jobId = await failedJob();
    state.broken = false;
    state.audioKept = false;
    // SCAN had been rebuilt once already: the mark stays on its run.
    await prisma.orm.public.HighlightStageRun.where({
      jobId,
      stage: HighlightStage.SCAN,
    }).updateAndCount({ errorCode: HighlightErrorCode.HIGHLIGHT_ASSET_MISSING });

    expect(await continueJob(jobId)).toBe(true);
    expect(await readStage(prisma, jobId, HighlightStage.SCAN)).toMatchObject({ errorCode: null });
    const job = await finishJob(jobId);

    expect(job.status).toBe('COMPLETED');
    expect(calls.scan).toBe(2);
  });

  it('without the new rewind the same job would fail: the mark really blocks a second one', async () => {
    const { state, calls } = pipeline();
    const jobId = await failedJob();
    state.broken = false;
    state.audioKept = false;
    await prisma.orm.public.HighlightStageRun.where({
      jobId,
      stage: HighlightStage.SCAN,
    }).updateAndCount({ errorCode: HighlightErrorCode.HIGHLIGHT_ASSET_MISSING });
    // Reopen the job the old way: the stage and units only, the mark left on SCAN.
    await prisma.orm.public.HighlightJob.where({ id: jobId }).updateAndCount({
      status: 'QUEUED',
      failureCode: null,
      finishedAt: null,
      startedAt: null,
    });
    await prisma.orm.public.HighlightStageRun.where({
      jobId,
      stage: HighlightStage.TRANSCRIBE,
    }).updateAndCount({ status: 'PENDING', errorCode: null });
    await prisma.orm.public.HighlightWorkUnit.where({ jobId, status: 'FAILED' }).updateAndCount({
      status: 'PENDING',
      attempts: 0,
    });

    const job = await finishJob(jobId);

    expect(job.status).toBe('FAILED');
    expect(calls.scan).toBe(1);
  });
});
