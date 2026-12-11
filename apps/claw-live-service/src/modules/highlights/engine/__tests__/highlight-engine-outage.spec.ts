// ADR-250: a step that fails because something ClawAI depends on is unreachable (chat, auth, the
// worker gateway) waits with the whole backoff for a bounded longer window, then fails cleanly. An
// ordinary failure still gets three tries, and a unit that takes the worker down is still stopped.

import { HighlightErrorCode, HighlightStage } from '@claw/shared-types';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  HIGHLIGHT_MAX_UNIT_OUTAGE_ATTEMPTS,
  HIGHLIGHT_UNIT_BACKOFF_SECONDS,
} from '../../contracts/constants/highlight-engine.constants';
import { HighlightUnitOutcomeKind } from '../../contracts/enums/highlight-unit-outcome-kind.enum';
import { HighlightGatewayUnavailableError } from '../../worker/errors/highlight-gateway-unavailable.error';
import { HighlightJobStateRepository } from '../repositories/highlight-job-state.repository';
import {
  createEngine,
  createPrisma,
  done,
  type Engine,
  freshPrisma,
  makeDue,
  readJob,
  readUnits,
  seedJob,
  type WorldOptions,
} from './support/highlight-engine-world';

let prisma = createPrisma();
let engine: Engine;

const retryWith = (errorCode: HighlightErrorCode) => ({
  kind: HighlightUnitOutcomeKind.RETRY as const,
  errorCode,
});

function build(options: WorldOptions): void {
  engine = createEngine(prisma, options);
}

beforeEach(async () => {
  prisma = await freshPrisma(prisma);
});
afterEach(async () => {
  await engine.reconciler.onModuleDestroy();
});
afterAll(async () => {
  await prisma.$disconnect?.();
});

/** Runs the job to its end, jumping over every backoff, and notes how long each wait was. */
async function run(jobId: string): Promise<{ status: string; waits: number[] }> {
  const waits: number[] = [];
  for (let pass = 0; pass < 40; pass += 1) {
    const before = Date.now();
    await engine.pass();
    const job = await readJob(prisma, jobId);
    if (job.status !== 'QUEUED' && job.status !== 'RUNNING') return { status: job.status, waits };
    if (job.resumeAt !== null) waits.push(Math.round((job.resumeAt.getTime() - before) / 1000));
    await makeDue(prisma, jobId);
  }
  throw new Error('the job did not finish');
}

describe('an outage of something the pipeline depends on', () => {
  it.each([
    HighlightErrorCode.HIGHLIGHT_MODEL_UNAVAILABLE,
    HighlightErrorCode.HIGHLIGHT_BILLING_UNAVAILABLE,
    HighlightErrorCode.HIGHLIGHT_TRANSCRIPTION_FAILED,
  ])('%s outlasting three tries no longer fails the job', async (errorCode) => {
    let tries = 0;
    const runUnit = vi.fn(async () => {
      tries += 1;
      return tries <= 5 ? retryWith(errorCode) : done();
    });
    build({ handlers: { [HighlightStage.JUDGE]: { runUnit } } });
    const jobId = await seedJob(prisma);

    const result = await run(jobId);

    expect(result.status).toBe('COMPLETED');
    expect(runUnit).toHaveBeenCalledTimes(6);
    // The planned 300 s wait is used.
    expect(Math.max(...result.waits)).toBeGreaterThanOrEqual(299);
  });

  it('is bounded: it fails cleanly after the longer window, with no lease and no running unit', async () => {
    const runUnit = vi.fn(async () => retryWith(HighlightErrorCode.HIGHLIGHT_MODEL_UNAVAILABLE));
    build({ handlers: { [HighlightStage.ACQUIRE]: { runUnit } } });
    const jobId = await seedJob(prisma);

    const result = await run(jobId);

    expect(result.status).toBe('FAILED');
    expect(runUnit).toHaveBeenCalledTimes(HIGHLIGHT_MAX_UNIT_OUTAGE_ATTEMPTS);
    const waited = result.waits.reduce((sum, wait) => sum + wait, 0);
    expect(waited).toBeGreaterThan(15 * 60);
    expect(waited).toBeLessThan(40 * 60);
    expect(await readJob(prisma, jobId)).toMatchObject({
      leaseOwner: null,
      resumeAt: null,
      failureCode: 'HIGHLIGHT_MODEL_UNAVAILABLE',
    });
    expect(await readUnits(prisma, jobId, HighlightStage.ACQUIRE)).toMatchObject([
      { status: 'FAILED', errorCode: 'HIGHLIGHT_MODEL_UNAVAILABLE' },
    ]);
  });

  it.each([
    ['the worker cannot reach the API', () => new HighlightGatewayUnavailableError(null)],
    [
      'a service refuses the connection',
      () => new TypeError('fetch failed', { cause: { code: 'ECONNREFUSED' } }),
    ],
    [
      'a connection is reset',
      () => new TypeError('fetch failed', { cause: { code: 'ECONNRESET' } }),
    ],
  ])('a thrown error because %s waits like an outage', async (_label, thrown) => {
    let tries = 0;
    const runUnit = vi.fn(async () => {
      tries += 1;
      if (tries <= 5) throw thrown();
      return done();
    });
    build({ handlers: { [HighlightStage.RENDER]: { runUnit } } });
    const jobId = await seedJob(prisma);

    expect((await run(jobId)).status).toBe('COMPLETED');
    expect(runUnit).toHaveBeenCalledTimes(6);
  });

  it('a failure that ends the stage starts no other unit and fails the job', async () => {
    const runUnit = vi.fn(async () => ({
      kind: HighlightUnitOutcomeKind.FAIL as const,
      errorCode: HighlightErrorCode.HIGHLIGHT_MODEL_UNAVAILABLE,
      endsStage: true,
    }));
    const plan = async () =>
      Array.from({ length: 40 }, (_, at) => ({ unitKey: `chunk:${String(at)}`, phase: 0 }));
    build({ handlers: { [HighlightStage.TRANSCRIBE]: { runUnit, plan, concurrency: () => 2 } } });
    const jobId = await seedJob(prisma);

    expect((await run(jobId)).status).toBe('FAILED');

    // The two already running, never the other 38 and never a retry.
    expect(runUnit).toHaveBeenCalledTimes(2);
    expect(await readJob(prisma, jobId)).toMatchObject({
      failureCode: 'HIGHLIGHT_MODEL_UNAVAILABLE',
      leaseOwner: null,
    });
  });

  it('an ordinary failure keeps its three tries', async () => {
    const runUnit = vi.fn(async () => {
      throw new Error('a bug');
    });
    build({ handlers: { [HighlightStage.ACQUIRE]: { runUnit } } });
    const jobId = await seedJob(prisma);

    expect((await run(jobId)).status).toBe('FAILED');
    expect(runUnit).toHaveBeenCalledTimes(3);
  });

  it('the longest wait stays the planned one', () => {
    expect(Math.max(...HIGHLIGHT_UNIT_BACKOFF_SECONDS)).toBe(300);
  });
});

describe('a unit found running by a new claim', () => {
  async function unitAfterTakeover(attempts: number, errorCode: string | null): Promise<string> {
    build({});
    const jobId = await seedJob(prisma);
    await prisma.highlightWorkUnit.create({
      data: {
        jobId,
        stage: 'JUDGE',
        unitKey: 'main',
        status: 'RUNNING',
        attempts,
        errorCode,
      },
    });
    const state = new HighlightJobStateRepository(prisma as never);
    await state.failExhaustedUnits(prisma as never, jobId, HighlightErrorCode.HIGHLIGHT_POISON);
    const [unit] = await readUnits(prisma, jobId, HighlightStage.JUDGE);
    return unit?.status ?? '';
  }

  it.each([
    [2, null, 'RUNNING'],
    [3, null, 'FAILED'],
    [3, 'HIGHLIGHT_STAGE_FAILED', 'FAILED'],
    [5, 'HIGHLIGHT_MODEL_UNAVAILABLE', 'RUNNING'],
    [HIGHLIGHT_MAX_UNIT_OUTAGE_ATTEMPTS, 'HIGHLIGHT_MODEL_UNAVAILABLE', 'FAILED'],
  ])('with %i attempts and %s is %s', async (attempts, errorCode, status) => {
    await expect(unitAfterTakeover(attempts, errorCode)).resolves.toBe(status);
  });
});
