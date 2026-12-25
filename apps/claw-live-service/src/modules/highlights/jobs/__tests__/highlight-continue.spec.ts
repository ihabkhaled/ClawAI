// ADR-270 amendment through the real routes: `POST /highlights/jobs/:id/continue` puts the SAME failed
// job back to QUEUED and keeps every finished unit, the source and every charge. Who may continue it,
// the refund race, the running-jobs limit and the gate are the money-safe edges proven here.

import { ALICE, BOB, HighlightWorld, seededPolicy } from './fixtures/highlight-world.fixture';

vi.mock('../../../../common/utilities/live-role.utility', () => ({
  currentRoleRunsHighlightEngine: () => false,
  currentRoleRunsHighlightPublishing: () => false,
}));

const SETTINGS = {
  outputLanguage: 'en',
  aspect: 'PORTRAIT',
  clipCount: 3,
  clipMinMs: 20_000,
  clipMaxMs: 60_000,
  categories: ['BEST_SCENE'],
  userNote: '',
};
const MODELS = [
  { provider: 'GEMINI', model: 'a' },
  { provider: 'GEMINI', model: 'b' },
  { provider: 'OLLAMA', model: 'c' },
];

let world: HighlightWorld;

beforeEach(async () => {
  world = await HighlightWorld.start();
});

afterEach(async () => {
  await world.app.close();
});

const create = (user: string, key: string) =>
  world.call('POST', '/highlights/jobs', {
    user,
    body: {
      probeToken: `probe-of-${user}`,
      settings: SETTINGS,
      models: MODELS,
      publish: { visibility: 'PRIVATE', autoUpload: false },
      approvedMaxMicroUsd: 2_000_000,
      policyVersion: 1,
    },
    headers: { 'idempotency-key': key },
  });

const doContinue = (jobId: string, user = ALICE) =>
  world.call('POST', `/highlights/jobs/${jobId}/continue`, { user });

const jobRow = (jobId: string) =>
  world.prisma.highlightJob.rows.find((row) => row['id'] === jobId)!;
const unit = (stage: string, unitKey: string) =>
  world.prisma.highlightWorkUnit.rows.find(
    (row) => row['stage'] === stage && row['unitKey'] === unitKey,
  )!;
const stageRun = (stage: string) =>
  world.prisma.highlightStageRun.rows.find((row) => row['stage'] === stage)!;

/**
 * A job that failed in TRANSCRIBE: ACQUIRE and SCAN are done (SCAN used its one rewind), chunk:0 is
 * DONE, chunk:1 failed for good, chunk:2 was waiting for a retry, and the optional RESEARCH stage had
 * failed earlier and the job went on without it.
 */
async function failedJob(user = ALICE, key = 'k-1'): Promise<string> {
  const created = await create(user, key);
  expect(created.status).toBe(201);
  const jobId = String(created.body['id']);
  const finished = new Date();
  Object.assign(jobRow(jobId), {
    status: 'FAILED',
    failureCode: 'HIGHLIGHT_MODEL_UNAVAILABLE',
    finishedAt: finished,
    startedAt: new Date(Date.now() - 3_600_000),
    sourceExpiresAt: new Date(Date.now() + 3_600_000),
    clipsExpireAt: new Date(Date.now() + 3_600_000),
    finishedEventPendingAt: finished,
    chargedMicroUsd: 1_234n,
    progressPercent: 31,
    generation: 7,
    staleClaims: 4,
    currentStage: null,
  });
  const runs: Array<[string, Record<string, unknown>]> = [
    ['PREFLIGHT', { status: 'SUCCEEDED', finishedAt: finished }],
    ['ACQUIRE', { status: 'SUCCEEDED', finishedAt: finished }],
    ['SCAN', { status: 'SUCCEEDED', finishedAt: finished, errorCode: 'HIGHLIGHT_ASSET_MISSING' }],
    ['TRANSCRIBE', { status: 'FAILED', finishedAt: finished, errorCode: 'HIGHLIGHT_STAGE_FAILED' }],
    ['RESEARCH', { status: 'FAILED', finishedAt: finished, errorCode: 'HIGHLIGHT_STAGE_FAILED' }],
  ];
  for (const [stage, data] of runs) {
    world.prisma.highlightStageRun.add({ jobId, stage, unitsDone: 3, ...data });
  }
  const units: Array<[string, string, Record<string, unknown>]> = [
    ['ACQUIRE', 'main', { status: 'DONE', attempts: 1 }],
    ['TRANSCRIBE', 'chunk:0', { status: 'DONE', attempts: 1 }],
    [
      'TRANSCRIBE',
      'chunk:1',
      { status: 'FAILED', attempts: 3, errorCode: 'HIGHLIGHT_STAGE_FAILED' },
    ],
    ['TRANSCRIBE', 'chunk:2', { status: 'PENDING', attempts: 2, nextAttemptAt: new Date() }],
    [
      'RESEARCH',
      'identify',
      { status: 'FAILED', attempts: 3, errorCode: 'HIGHLIGHT_STAGE_FAILED' },
    ],
  ];
  for (const [stage, unitKey, data] of units) {
    world.prisma.highlightWorkUnit.add({ jobId, stage, unitKey, ...data });
  }
  return jobId;
}

describe('the owner continues a failed job', () => {
  it('queues the same job again and keeps what was done and paid', async () => {
    const jobId = await failedJob();

    const answer = await doContinue(jobId);

    expect(answer.status).toBe(200);
    expect(answer.body).toMatchObject({ id: jobId, status: 'QUEUED', failureCode: null });
    expect(world.prisma.highlightJob.rows).toHaveLength(1);
    const row = jobRow(jobId);
    expect(row).toMatchObject({
      status: 'QUEUED',
      failureCode: null,
      finishedAt: null,
      sourceExpiresAt: null,
      clipsExpireAt: null,
      finishedEventPendingAt: null,
      resumeAt: null,
      pauseReason: null,
      leaseOwner: null,
      staleClaims: 0,
      // The money, the progress and the fencing token are untouched.
      chargedMicroUsd: 1_234n,
      progressPercent: 31,
      generation: 7,
    });
    // A fresh run budget: the engine sets the start time when it takes the job.
    expect(row['startedAt']).toBeNull();
  });

  it('puts the failed stage and its failed and waiting units back, never a finished one', async () => {
    const jobId = await failedJob();

    await doContinue(jobId);

    expect(unit('ACQUIRE', 'main')).toMatchObject({ status: 'DONE', attempts: 1 });
    expect(unit('TRANSCRIBE', 'chunk:0')).toMatchObject({ status: 'DONE', attempts: 1 });
    for (const key of ['chunk:1', 'chunk:2']) {
      expect(unit('TRANSCRIBE', key)).toMatchObject({
        status: 'PENDING',
        attempts: 0,
        nextAttemptAt: null,
        errorCode: null,
      });
    }
    expect(stageRun('TRANSCRIBE')).toMatchObject({
      status: 'PENDING',
      errorCode: null,
      finishedAt: null,
      unitsDone: 1,
    });
    expect(stageRun('ACQUIRE')).toMatchObject({ status: 'SUCCEEDED' });
  });

  it('does not run an optional stage again that failed and let the job go on', async () => {
    const jobId = await failedJob();

    await doContinue(jobId);

    expect(stageRun('RESEARCH')).toMatchObject({
      status: 'FAILED',
      errorCode: 'HIGHLIGHT_STAGE_FAILED',
    });
    expect(unit('RESEARCH', 'identify')).toMatchObject({ status: 'FAILED', attempts: 3 });
  });

  it('runs an optional stage that was only closed under a failing job', async () => {
    const jobId = await failedJob();
    Object.assign(stageRun('RESEARCH'), { finishedAt: null, errorCode: null });

    await doContinue(jobId);

    expect(stageRun('RESEARCH')).toMatchObject({ status: 'PENDING' });
    expect(unit('RESEARCH', 'identify')).toMatchObject({ status: 'PENDING', attempts: 0 });
  });

  it('gives the job one more rewind: the used mark is cleared from the producing stage', async () => {
    const jobId = await failedJob();

    await doContinue(jobId);

    expect(stageRun('SCAN')).toMatchObject({ status: 'SUCCEEDED', errorCode: null });
  });

  it('tells the open page: a job status frame is published for the job', async () => {
    const jobId = await failedJob();

    await doContinue(jobId);

    expect(world.ports.events.publish).toHaveBeenCalledWith(
      jobId,
      expect.objectContaining({ data: expect.objectContaining({ status: 'QUEUED' }) }),
    );
  });
});

describe('who may continue', () => {
  it('answers a 404 to anybody else and to an id nobody has, and changes nothing', async () => {
    const jobId = await failedJob();

    for (const [id, user] of [
      [jobId, BOB],
      ['no-such-job', ALICE],
    ] as const) {
      const answer = await doContinue(id, user);
      expect([answer.status, answer.body['errorCode']]).toEqual([404, 'HIGHLIGHT_NOT_FOUND']);
    }
    expect(jobRow(jobId)['status']).toBe('FAILED');
  });

  it.each(['CANCELLED', 'COMPLETED_PARTIAL', 'COMPLETED', 'QUEUED', 'RUNNING', 'PAUSED_CREDITS'])(
    'refuses a %s job with 409 and changes nothing',
    async (status) => {
      const jobId = await failedJob();
      jobRow(jobId)['status'] = status;

      const answer = await doContinue(jobId);

      expect([answer.status, answer.body['errorCode']]).toEqual([409, 'HIGHLIGHT_INVALID_STATE']);
      expect(unit('TRANSCRIBE', 'chunk:1')).toMatchObject({ status: 'FAILED', attempts: 3 });
    },
  );

  it.each([
    ['held by an engine', { leaseOwner: 'worker-1' }],
    ['whose results are wiped', { resultsWipedAt: new Date() }],
    ['being deleted', { deleteRequestedAt: new Date() }],
  ])('refuses a failed job %s', async (_name, change) => {
    const jobId = await failedJob();
    Object.assign(jobRow(jobId), change);

    const answer = await doContinue(jobId);

    expect(answer.status).toBe(409);
    expect(jobRow(jobId)['status']).toBe('FAILED');
  });

  it('refuses an uploaded-file job whose kept file went to a retry', async () => {
    const jobId = await failedJob();
    Object.assign(jobRow(jobId), { sourceKind: 'UPLOAD', sourceUploadId: null });

    expect((await doContinue(jobId)).status).toBe(409);
  });

  it('refuses a job with nothing left to run (every stage passed, no clip came out)', async () => {
    const jobId = await failedJob();
    jobRow(jobId)['failureCode'] = 'HIGHLIGHT_NO_CLIPS';
    world.prisma.highlightStageRun.rows.length = 0;
    const stages = [
      'PREFLIGHT',
      'ACQUIRE',
      'SCAN',
      'TRANSCRIBE',
      'RESEARCH',
      'OBSERVE',
      'CANDIDATES',
      'JUDGE',
      'COPY',
      'RENDER',
      'FINALIZE',
    ];
    for (const stage of stages) {
      world.prisma.highlightStageRun.add({ jobId, stage, status: 'SUCCEEDED' });
    }

    const answer = await doContinue(jobId);

    expect([answer.status, answer.body['errorCode']]).toEqual([409, 'HIGHLIGHT_INVALID_STATE']);
    expect(jobRow(jobId)['status']).toBe('FAILED');
  });
});

describe('the refund of a failed job', () => {
  const enroll = (jobId: string, change: Record<string, unknown> = {}) =>
    world.prisma.highlightJobRefund.add({
      jobId,
      userId: ALICE,
      attempts: 0,
      completedAt: null,
      refundedMicroUsd: null,
      ...change,
    });

  it('is closed in the same step when nothing was sent to auth yet', async () => {
    const jobId = await failedJob();
    enroll(jobId);

    const answer = await doContinue(jobId);

    expect(answer.status).toBe(200);
    // Removed, not closed: the database enrols the job again if it fails a second time.
    expect(world.prisma.highlightJobRefund.rows).toHaveLength(0);
    expect(jobRow(jobId)['status']).toBe('QUEUED');
  });

  it.each([
    ['an attempt was booked', { attempts: 1 }],
    ['the refund was finished', { attempts: 1, completedAt: new Date(), refundedMicroUsd: 500n }],
    ['the refund was closed with nothing to return', { completedAt: new Date() }],
  ])('refuses with 409 and keeps the row when %s', async (_name, change) => {
    const jobId = await failedJob();
    enroll(jobId, change);

    const answer = await doContinue(jobId);

    expect([answer.status, answer.body['errorCode']]).toEqual([409, 'HIGHLIGHT_INVALID_STATE']);
    expect(world.prisma.highlightJobRefund.rows).toHaveLength(1);
    expect(jobRow(jobId)['status']).toBe('FAILED');
    expect(unit('TRANSCRIBE', 'chunk:1')).toMatchObject({ status: 'FAILED', attempts: 3 });
  });
});

describe('the gate and the plan limits', () => {
  it('continues at the monthly money limit: the job was started and failed through us', async () => {
    const jobId = await failedJob();
    world.startGate.assertMayStart.mockClear();
    world.quotas.set(ALICE, {
      dailyLimit: 100_000,
      used: 0,
      remaining: 100_000,
      unlimited: false,
      adminBypass: false,
      providerCostReached: true,
    });

    expect((await doContinue(jobId)).status).toBe(200);
    expect(world.startGate.assertMayStart).not.toHaveBeenCalled();
  });

  it('refuses with 429 when the plan already runs its limit of jobs, and changes nothing', async () => {
    const jobId = await failedJob();
    // Pro runs one job at a time: a second new job is queued meanwhile.
    expect((await create(ALICE, 'k-2')).status).toBe(201);

    const answer = await doContinue(jobId);

    expect([answer.status, answer.body['errorCode']]).toEqual([429, 'HIGHLIGHT_CONCURRENCY_LIMIT']);
    expect(jobRow(jobId)['status']).toBe('FAILED');
    expect(unit('TRANSCRIBE', 'chunk:1')).toMatchObject({ status: 'FAILED' });
  });

  it('counts only other running jobs: a user with no other job continues', async () => {
    const jobId = await failedJob();

    expect((await doContinue(jobId)).status).toBe(200);
  });

  it('refuses while the feature is off or stopped, and the job stays failed', async () => {
    const jobId = await failedJob();
    world.usePolicy({ featureEnabled: false });

    const answer = await doContinue(jobId);

    expect([answer.status, answer.body['errorCode']]).toEqual([403, 'FEATURE_PLATFORM_CLOSED']);
    expect(jobRow(jobId)['status']).toBe('FAILED');
    world.usePolicy({ killSwitch: true, featureEnabled: true });
    expect((await doContinue(jobId)).status).toBe(403);
    expect(jobRow(jobId)['status']).toBe('FAILED');
  });

  it('records the continue, which counts against the day like a new job', async () => {
    const jobId = await failedJob();

    expect((await doContinue(jobId)).status).toBe(200);

    expect(world.prisma.highlightJobContinue.rows).toEqual([
      expect.objectContaining({ userId: ALICE, jobId }),
    ]);
  });

  it('refuses with 429 once the day is used up, counting earlier continues', async () => {
    const jobId = await failedJob();
    // The job itself and two continues of it today: Pro's three a day are used.
    for (let index = 0; index < 2; index += 1) {
      world.prisma.highlightJobContinue.add({ userId: ALICE, jobId });
    }

    const answer = await doContinue(jobId);

    expect([answer.status, answer.body['errorCode']]).toEqual([429, 'HIGHLIGHT_DAILY_JOB_LIMIT']);
    expect(jobRow(jobId)['status']).toBe('FAILED');
    expect(world.prisma.highlightJobContinue.rows).toHaveLength(2);
    // A new job is refused the same way: continues and new jobs share the day.
    expect((await create(ALICE, 'k-2')).body['errorCode']).toBe('HIGHLIGHT_DAILY_JOB_LIMIT');
  });

  it('refuses with 429 when finishing would pass the month: our failure stopped counting', async () => {
    const config = seededPolicy();
    world.usePolicy({
      plans: { ...config.plans, pro: { ...config.plans['pro']!, jobsPerDay: 5, jobsPerMonth: 1 } },
    });
    const jobId = await failedJob();
    world.prisma.highlightTombstone.add({
      jobId: 'done-this-month',
      userId: ALICE,
      jobCreatedAt: new Date(),
      failureCode: null,
    });

    const answer = await doContinue(jobId);

    expect([answer.status, answer.body['errorCode']]).toEqual([429, 'HIGHLIGHT_MONTHLY_JOB_LIMIT']);
    expect(jobRow(jobId)['status']).toBe('FAILED');
  });

  it('lets a job from an earlier month go on: finishing adds nothing to this month', async () => {
    const config = seededPolicy();
    world.usePolicy({
      plans: { ...config.plans, pro: { ...config.plans['pro']!, jobsPerDay: 5, jobsPerMonth: 1 } },
    });
    const jobId = await failedJob();
    jobRow(jobId)['createdAt'] = new Date(Date.UTC(2000, 0, 15));
    world.prisma.highlightTombstone.add({
      jobId: 'done-this-month',
      userId: ALICE,
      jobCreatedAt: new Date(),
      failureCode: null,
    });

    expect((await doContinue(jobId)).status).toBe(200);
  });

  it.each([
    'HIGHLIGHT_POISON',
    'HIGHLIGHT_UPLOAD_INFECTED',
    'HIGHLIGHT_SOURCE_UNSUPPORTED',
    'HIGHLIGHT_SOURCE_TOO_LONG',
    'HIGHLIGHT_SOURCE_EXPIRED',
  ])('refuses with 409 a job that failed with %s: it would only fail again', async (code) => {
    const jobId = await failedJob();
    jobRow(jobId)['failureCode'] = code;

    const answer = await doContinue(jobId);

    expect([answer.status, answer.body['errorCode']]).toEqual([409, 'HIGHLIGHT_INVALID_STATE']);
    expect(jobRow(jobId)).toMatchObject({ status: 'FAILED', failureCode: code, staleClaims: 4 });
    expect(world.prisma.highlightJobContinue.rows).toHaveLength(0);
  });

  it('refuses a plan that is disabled, as creating does', async () => {
    const jobId = await failedJob();
    world.plans.set(ALICE, 'no-such-plan');

    const answer = await doContinue(jobId);

    expect(answer.status).toBe(403);
    expect(jobRow(jobId)['status']).toBe('FAILED');
  });
});
