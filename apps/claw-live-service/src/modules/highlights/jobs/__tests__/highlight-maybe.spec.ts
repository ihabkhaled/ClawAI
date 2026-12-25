// Maybe clips (owner decision 8) through the real routes: `GET /highlights/jobs/:id/maybes` lists the
// moments below the quality bar that could fill the places a finished job has left, and
// `POST .../maybes/:candidateId/pick` creates one PENDING clip and puts the job back to QUEUED with
// only RENDER and FINALIZE open. The owner check, the wrong states, idempotency, the clip ceiling and
// the money edge (the approved maximum) are proven here.

import { HttpException } from '@nestjs/common';
import { ALICE, BOB, HighlightWorld } from './fixtures/highlight-world.fixture';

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
/** The seeded price of one rendition, and the job here makes one shape. */
const PICK_COST = 30_000;
const HOUR = 3_600_000;

let world: HighlightWorld;

beforeEach(async () => {
  world = await HighlightWorld.start();
});

afterEach(async () => {
  await world.app.close();
});

const jobRow = (jobId: string) =>
  world.prisma.highlightJob.rows.find((row) => row['id'] === jobId)!;
const stageRun = (stage: string) =>
  world.prisma.highlightStageRun.rows.find((row) => row['stage'] === stage)!;
const unit = (stage: string, unitKey: string) =>
  world.prisma.highlightWorkUnit.rows.find(
    (row) => row['stage'] === stage && row['unitKey'] === unitKey,
  )!;

const verdict = (dropReason: string | null) => ({
  support: 0.4,
  agreement: 'MIXED',
  agreementScore: 0.5,
  boundary: 'SOFT',
  verification: 'PASS',
  flags: [],
  dropReason,
  briefRevision: null,
});

function candidate(
  jobId: string,
  key: string,
  startMs: number,
  finalScore: number,
  dropReason: string | null,
  status = 'REJECTED',
): string {
  const row = world.prisma.highlightCandidate.add({
    jobId,
    candidateKey: key,
    startMs,
    endMs: startMs + 30_000,
    category: 'BEST_SCENE',
    reason: `observed ${key}`,
    evidence: [{ source: 'AUDIO', atMs: startMs + 5_000, note: null }],
    finalScore,
    status,
    rank: null,
    details: verdict(dropReason),
  });
  world.prisma.highlightVote.add({
    candidateId: row['id'],
    modelPosition: 0,
    score: finalScore,
    comment: `the judge liked ${key}`,
  });
  return String(row['id']);
}

/**
 * A finished job asked for 3 clips and got 1: clip 1 is READY (its moment is 0 to 30 s). The seven
 * rejected candidates are one of every kind a judge can reject.
 */
async function finishedJob(user = ALICE, key = 'k-1') {
  const created = await world.call('POST', '/highlights/jobs', {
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
  expect(created.status).toBe(201);
  const jobId = String(created.body['id']);
  const finished = new Date();
  Object.assign(jobRow(jobId), {
    status: 'COMPLETED_PARTIAL',
    progressPercent: 100,
    startedAt: new Date(finished.getTime() - HOUR),
    finishedAt: finished,
    sourceExpiresAt: new Date(finished.getTime() + HOUR),
    clipsExpireAt: new Date(finished.getTime() + 2 * HOUR),
    finishedEventPendingAt: null,
    chargedMicroUsd: 500_000n,
    generation: 5,
  });
  const chosen = candidate(jobId, 'c0', 0, 80, null, 'SELECTED');
  world.prisma.highlightClip.add({
    jobId,
    rank: 1,
    candidateId: chosen,
    startMs: 0,
    endMs: 30_000,
    category: 'BEST_SCENE',
    status: 'READY',
    title: 'The first',
    description: '',
    tags: '',
    language: 'en',
    copyVersion: 1,
    editedByUser: false,
    explanation: null,
    captions: null,
    errorCode: null,
    renditions: [],
    edits: [],
    candidate: { finalScore: 80, votes: [] },
    job: jobRow(jobId),
  });
  const ids = {
    best: candidate(jobId, 'low-best', 100_000, 52, 'LOW_QUALITY'),
    second: candidate(jobId, 'low-second', 200_000, 40, 'LOW_QUALITY'),
    overlapping: candidate(jobId, 'low-overlap', 10_000, 54, 'LOW_QUALITY'),
    third: candidate(jobId, 'low-third', 300_000, 30, 'LOW_QUALITY'),
    duplicate: candidate(jobId, 'dup', 400_000, 53, 'DUPLICATE'),
    promo: candidate(jobId, 'promo', 500_000, 53, 'PROMOTIONAL'),
    notSelected: candidate(jobId, 'ns', 600_000, 70, 'NOT_SELECTED'),
  };
  for (const stage of ['COPY', 'RENDER', 'FINALIZE']) {
    world.prisma.highlightStageRun.add({ jobId, stage, status: 'SUCCEEDED', finishedAt: finished });
  }
  world.prisma.highlightWorkUnit.add({ jobId, stage: 'FINALIZE', unitKey: 'main', status: 'DONE' });
  world.prisma.highlightWorkUnit.add({ jobId, stage: 'COPY', unitKey: 'clip:1', status: 'DONE' });
  return { jobId, ids };
}

const list = (jobId: string, user = ALICE) =>
  world.call('GET', `/highlights/jobs/${jobId}/maybes`, { user });
const pick = (jobId: string, candidateId: string, user = ALICE, body: unknown = {}) =>
  world.call('POST', `/highlights/jobs/${jobId}/maybes/${candidateId}/pick`, { user, body });

describe('listing the maybes', () => {
  it('offers the best below-the-bar moments, as many as there are places left', async () => {
    const { jobId, ids } = await finishedJob();

    const answer = await list(jobId);

    expect(answer.status).toBe(200);
    // 3 asked, 1 made: two places. The moment that overlaps the made clip, the duplicate, the
    // promotional one and the one that only lost to the cap are never offered.
    expect((answer.body['items'] as { id: string }[]).map((item) => item.id)).toEqual([
      ids.best,
      ids.second,
    ]);
    expect(answer.body).toMatchObject({
      openPlaces: 2,
      canPick: true,
      pickCostMicroUsd: PICK_COST,
      approvedMaxMicroUsd: 2_000_000,
      chargedMicroUsd: 500_000,
      requiredApprovedMaxMicroUsd: null,
    });
    expect((answer.body['items'] as unknown[])[0]).toEqual({
      id: ids.best,
      startMs: 100_000,
      endMs: 130_000,
      category: 'BEST_SCENE',
      score: 52,
      reason: 'the judge liked low-best',
      jurorCount: 1,
    });
  });

  it('asks for a higher approval only when the job cannot pay for one more render', async () => {
    const { jobId } = await finishedJob();
    jobRow(jobId)['chargedMicroUsd'] = BigInt(2_000_000 - PICK_COST + 1);

    const answer = await list(jobId);

    expect(answer.body['requiredApprovedMaxMicroUsd']).toBe(2_000_001);
  });

  it('shrinks with the places: a job with all its clips offers nothing, and cannot pick', async () => {
    const { jobId } = await finishedJob();
    for (const rank of [2, 3]) {
      world.prisma.highlightClip.add({
        jobId,
        rank,
        candidateId: `other-${String(rank)}`,
        startMs: 700_000 + rank * 40_000,
        endMs: 720_000 + rank * 40_000,
        status: 'READY',
      });
    }

    const answer = await list(jobId);

    expect(answer.body).toMatchObject({ items: [], openPlaces: 0, canPick: false });
  });

  it('a deleted clip gives its place and its moment back', async () => {
    const { jobId, ids } = await finishedJob();
    const [only] = world.prisma.highlightClip.rows;
    Object.assign(only!, { status: 'DELETED' });

    const answer = await list(jobId);

    expect(answer.body['openPlaces']).toBe(3);
    expect((answer.body['items'] as { id: string }[]).map((item) => item.id)).toContain(
      ids.overlapping,
    );
  });

  it('shows the list while the job works, but never lets a pick start', async () => {
    const { jobId } = await finishedJob();
    jobRow(jobId)['status'] = 'RUNNING';

    const answer = await list(jobId);

    expect(answer.body).toMatchObject({ openPlaces: 2, canPick: false });
    expect((answer.body['items'] as unknown[]).length).toBe(2);
  });

  it.each(['FAILED', 'CANCELLED'])('offers nothing for a %s job', async (status) => {
    const { jobId } = await finishedJob();
    jobRow(jobId)['status'] = status;

    expect((await list(jobId)).body).toMatchObject({ items: [], canPick: false });
  });

  it('offers nothing once the results are gone, and cannot pick when the source is', async () => {
    const { jobId } = await finishedJob();
    jobRow(jobId)['sourceExpiresAt'] = new Date(Date.now() - 1_000);
    expect((await list(jobId)).body).toMatchObject({ canPick: false });

    jobRow(jobId)['resultsWipedAt'] = new Date();
    expect((await list(jobId)).body).toMatchObject({ items: [], canPick: false });
  });

  it('answers a 404 to anybody else and to an id nobody has', async () => {
    const { jobId } = await finishedJob();

    for (const [id, user] of [
      [jobId, BOB],
      ['no-such-job', ALICE],
    ] as const) {
      const answer = await list(id, user);
      expect([answer.status, answer.body['errorCode']]).toEqual([404, 'HIGHLIGHT_NOT_FOUND']);
    }
  });
});

describe('picking a maybe', () => {
  it('creates one PENDING clip and queues the job with only RENDER and FINALIZE open', async () => {
    const { jobId, ids } = await finishedJob();

    const answer = await pick(jobId, ids.best);

    expect(answer.status).toBe(202);
    expect(answer.body).toMatchObject({
      jobId,
      rank: 2,
      status: 'PENDING',
      startMs: 100_000,
      endMs: 130_000,
      category: 'BEST_SCENE',
      language: 'en',
    });
    expect(answer.body['title']).not.toBe('');
    expect(answer.body['explanation']).toMatchObject({
      reason: 'the judge liked low-best',
      jurorCount: 1,
    });
    const clips = world.prisma.highlightClip.rows;
    expect(clips).toHaveLength(2);
    expect(clips[1]).toMatchObject({ candidateId: ids.best, rank: 2, status: 'PENDING' });
    expect(
      world.prisma.highlightCandidate.rows.find((row) => row['id'] === ids.best),
    ).toMatchObject({ status: 'SELECTED', rank: 2 });
    const job = jobRow(jobId);
    expect(job).toMatchObject({
      status: 'QUEUED',
      finishedAt: null,
      sourceExpiresAt: null,
      clipsExpireAt: null,
      finishedEventPendingAt: null,
      leaseOwner: null,
      // The money, the progress and the fencing token are untouched; the cap already covered it.
      chargedMicroUsd: 500_000n,
      approvedMaxMicroUsd: 2_000_000n,
      generation: 5,
    });
    // A fresh run budget: the engine sets the start time when it takes the job.
    expect(job['startedAt']).toBeNull();
    for (const stage of ['RENDER', 'FINALIZE']) {
      expect(stageRun(stage)).toMatchObject({
        status: 'PENDING',
        errorCode: null,
        finishedAt: null,
      });
    }
    expect(unit('FINALIZE', 'main')).toMatchObject({ status: 'PENDING', attempts: 0 });
  });

  it('leaves COPY alone: the new clip keeps its template text', async () => {
    const { jobId, ids } = await finishedJob();

    await pick(jobId, ids.best);

    expect(stageRun('COPY')).toMatchObject({ status: 'SUCCEEDED' });
    expect(unit('COPY', 'clip:1')).toMatchObject({ status: 'DONE' });
  });

  it('tells the open page: a job frame and a clip frame are published', async () => {
    const { jobId, ids } = await finishedJob();

    await pick(jobId, ids.best);

    expect(world.ports.events.publish).toHaveBeenCalledWith(
      jobId,
      expect.objectContaining({ data: expect.objectContaining({ status: 'QUEUED' }) }),
    );
    expect(world.ports.events.publish).toHaveBeenCalledWith(
      jobId,
      expect.objectContaining({ data: expect.objectContaining({ rank: 2, status: 'PENDING' }) }),
    );
  });

  it('is idempotent: asking again answers with the same clip and changes nothing', async () => {
    const { jobId, ids } = await finishedJob();
    const first = await pick(jobId, ids.best);
    const frames = world.ports.events.publish.mock.calls.length;
    Object.assign(jobRow(jobId), { status: 'RUNNING', leaseOwner: 'worker-1' });

    const second = await pick(jobId, ids.best);

    expect(second.status).toBe(202);
    expect(second.body['id']).toBe(first.body['id']);
    expect(world.prisma.highlightClip.rows).toHaveLength(2);
    expect(jobRow(jobId)['status']).toBe('RUNNING');
    expect(world.ports.events.publish.mock.calls).toHaveLength(frames);
  });

  it('numbers a second pick after the first, once the job has finished again', async () => {
    const { jobId, ids } = await finishedJob();
    await pick(jobId, ids.best);
    Object.assign(jobRow(jobId), {
      status: 'COMPLETED_PARTIAL',
      sourceExpiresAt: new Date(Date.now() + HOUR),
      clipsExpireAt: new Date(Date.now() + 2 * HOUR),
    });

    const answer = await pick(jobId, ids.second);

    expect([answer.status, answer.body['rank']]).toEqual([202, 3]);
  });

  it('refuses a pick while the first one still renders, so two picks never run at once', async () => {
    const { jobId, ids } = await finishedJob();
    await pick(jobId, ids.best);

    const answer = await pick(jobId, ids.second);

    expect([answer.status, answer.body['errorCode']]).toEqual([409, 'HIGHLIGHT_INVALID_STATE']);
    expect(world.prisma.highlightClip.rows).toHaveLength(2);
  });

  it('answers a 404 to anybody else and changes nothing', async () => {
    const { jobId, ids } = await finishedJob();

    const answer = await pick(jobId, ids.best, BOB);

    expect([answer.status, answer.body['errorCode']]).toEqual([404, 'HIGHLIGHT_NOT_FOUND']);
    expect(world.prisma.highlightClip.rows).toHaveLength(1);
    expect(jobRow(jobId)['status']).toBe('COMPLETED_PARTIAL');
  });

  it.each([
    ['one that lost only to the cap', 'notSelected'],
    ['a duplicate', 'duplicate'],
    ['a promotional one', 'promo'],
    ['one that touches a clip the job has', 'overlapping'],
  ] as const)('refuses %s with 404', async (_name, which) => {
    const { jobId, ids } = await finishedJob();

    const answer = await pick(jobId, ids[which]);

    expect([answer.status, answer.body['errorCode']]).toEqual([404, 'HIGHLIGHT_NOT_FOUND']);
    expect(world.prisma.highlightClip.rows).toHaveLength(1);
    expect(jobRow(jobId)['status']).toBe('COMPLETED_PARTIAL');
  });

  it('answers the candidate of a clip the job already has with that clip, and changes nothing', async () => {
    const { jobId } = await finishedJob();
    const chosen = String(world.prisma.highlightCandidate.rows[0]!['id']);

    const answer = await pick(jobId, chosen);

    expect([answer.status, answer.body['rank']]).toEqual([202, 1]);
    expect(world.prisma.highlightClip.rows).toHaveLength(1);
    expect(jobRow(jobId)['status']).toBe('COMPLETED_PARTIAL');
  });

  it('refuses an id that is not a candidate of this job', async () => {
    const { jobId } = await finishedJob();
    const other = await finishedJob(ALICE, 'k-2');

    const answer = await pick(jobId, other.ids.best);

    expect([answer.status, answer.body['errorCode']]).toEqual([404, 'HIGHLIGHT_NOT_FOUND']);
  });

  it.each(['QUEUED', 'RUNNING', 'PAUSED_CREDITS', 'FAILED', 'CANCELLED', 'CANCELLING'])(
    'refuses a %s job with 409',
    async (status) => {
      const { jobId, ids } = await finishedJob();
      jobRow(jobId)['status'] = status;

      const answer = await pick(jobId, ids.best);

      expect([answer.status, answer.body['errorCode']]).toEqual([409, 'HIGHLIGHT_INVALID_STATE']);
      expect(world.prisma.highlightClip.rows).toHaveLength(1);
    },
  );

  it.each([
    ['held by an engine', { leaseOwner: 'worker-1' }],
    ['being deleted', { deleteRequestedAt: new Date() }],
  ])('refuses a finished job %s and leaves no clip behind', async (_name, change) => {
    const { jobId, ids } = await finishedJob();
    Object.assign(jobRow(jobId), change);

    const answer = await pick(jobId, ids.best);

    expect(answer.status).toBe(409);
  });

  it('refuses when the source video is gone: the engine would have to fetch it again', async () => {
    const { jobId, ids } = await finishedJob();
    jobRow(jobId)['sourceExpiresAt'] = new Date(Date.now() - 1_000);

    const answer = await pick(jobId, ids.best);

    expect([answer.status, answer.body['errorCode']]).toEqual([409, 'HIGHLIGHT_SOURCE_EXPIRED']);
    expect(world.prisma.highlightClip.rows).toHaveLength(1);
  });

  it('refuses when the results are over', async () => {
    const { jobId, ids } = await finishedJob();
    jobRow(jobId)['clipsExpireAt'] = new Date(Date.now() - 1_000);

    const answer = await pick(jobId, ids.best);

    expect([answer.status, answer.body['errorCode']]).toEqual([410, 'HIGHLIGHT_RESULTS_EXPIRED']);
  });

  it('refuses over the clip ceiling: every place the user asked for is taken', async () => {
    const { jobId, ids } = await finishedJob();
    for (const rank of [2, 3]) {
      world.prisma.highlightClip.add({
        jobId,
        rank,
        candidateId: `other-${String(rank)}`,
        startMs: 800_000 + rank * 40_000,
        endMs: 820_000 + rank * 40_000,
        status: 'READY',
      });
    }

    const answer = await pick(jobId, ids.best);

    expect([answer.status, answer.body['errorCode']]).toEqual([409, 'HIGHLIGHT_INVALID_STATE']);
    expect(world.prisma.highlightClip.rows).toHaveLength(3);
  });

  it('refuses a user already running as many jobs as the plan allows', async () => {
    const { jobId, ids } = await finishedJob();
    world.prisma.highlightJob.add({ userId: ALICE, status: 'RUNNING', createdAt: new Date() });

    const answer = await pick(jobId, ids.best);

    expect([answer.status, answer.body['errorCode']]).toEqual([429, 'HIGHLIGHT_CONCURRENCY_LIMIT']);
    expect(world.prisma.highlightClip.rows).toHaveLength(1);
  });

  it('is new work: refused while the feature is closed', async () => {
    const { jobId, ids } = await finishedJob();
    world.usePolicy({ featureEnabled: false });

    const answer = await pick(jobId, ids.best);

    expect(answer.status).toBe(403);
    expect(world.prisma.highlightClip.rows).toHaveLength(1);
  });

  it('reads a body it does not know as a 400', async () => {
    const { jobId, ids } = await finishedJob();

    const answer = await pick(jobId, ids.best, ALICE, { price: 1 });

    expect(answer.status).toBe(400);
  });
});

describe('a pick is new paid work', () => {
  it('asks the money limit once, and the replay of the same pick does not ask again', async () => {
    const { jobId, ids } = await finishedJob();
    world.startGate.assertMayStart.mockClear();

    await pick(jobId, ids.best);
    await pick(jobId, ids.best);

    expect(world.startGate.assertMayStart.mock.calls).toEqual([[ALICE]]);
  });

  it('refuses at the limit and changes nothing', async () => {
    const { jobId, ids } = await finishedJob();
    world.startGate.assertMayStart.mockRejectedValueOnce(
      new HttpException({ errorCode: 'PROVIDER_COST_BUDGET_EXCEEDED' }, 402),
    );

    const refused = await pick(jobId, ids.best);

    expect([refused.status, refused.body['errorCode']]).toEqual([
      402,
      'PROVIDER_COST_BUDGET_EXCEEDED',
    ]);
    expect(world.prisma.highlightClip.rows).toHaveLength(1);
    expect(jobRow(jobId)['status']).toBe('COMPLETED_PARTIAL');
  });

  it('does not ask for a job that is still running', async () => {
    const { jobId, ids } = await finishedJob();
    jobRow(jobId)['status'] = 'RUNNING';
    world.startGate.assertMayStart.mockClear();

    expect((await pick(jobId, ids.best)).status).toBe(409);
    expect(world.startGate.assertMayStart).not.toHaveBeenCalled();
  });
});

describe('paying for a pick', () => {
  it('needs a higher approved maximum when the job cannot pay for one more render', async () => {
    const { jobId, ids } = await finishedJob();
    jobRow(jobId)['chargedMicroUsd'] = BigInt(2_000_000 - PICK_COST + 1);

    const answer = await pick(jobId, ids.best);

    expect([answer.status, answer.body['errorCode']]).toEqual([400, 'HIGHLIGHT_APPROVAL_TOO_LOW']);
    expect(world.prisma.highlightClip.rows).toHaveLength(1);
    expect(jobRow(jobId)['status']).toBe('COMPLETED_PARTIAL');
  });

  it('takes the raise the user sent, and runs under it from now on', async () => {
    const { jobId, ids } = await finishedJob();
    jobRow(jobId)['chargedMicroUsd'] = BigInt(2_000_000 - PICK_COST + 1);

    const answer = await pick(jobId, ids.best, ALICE, { approvedMaxMicroUsd: 2_000_001 });

    expect(answer.status).toBe(202);
    expect(jobRow(jobId)['approvedMaxMicroUsd']).toBe(2_000_001n);
  });

  it('never lowers the approval, and a raise that still does not cover the render is refused', async () => {
    const { jobId, ids } = await finishedJob();

    const lower = await pick(jobId, ids.best, ALICE, { approvedMaxMicroUsd: 1_999_999 });
    expect([lower.status, lower.body['errorCode']]).toEqual([400, 'HIGHLIGHT_APPROVAL_TOO_LOW']);

    jobRow(jobId)['chargedMicroUsd'] = 2_000_000n;
    const short = await pick(jobId, ids.best, ALICE, {
      approvedMaxMicroUsd: 2_000_000 + PICK_COST - 1,
    });
    expect([short.status, short.body['errorCode']]).toEqual([400, 'HIGHLIGHT_APPROVAL_TOO_LOW']);
    expect(world.prisma.highlightClip.rows).toHaveLength(1);
  });

  it('keeps a raise under the policy ceiling', async () => {
    const { jobId, ids } = await finishedJob();

    const answer = await pick(jobId, ids.best, ALICE, { approvedMaxMicroUsd: 100_000_001 });

    expect([answer.status, answer.body['errorCode']]).toEqual([400, 'HIGHLIGHT_APPROVAL_TOO_HIGH']);
    expect(world.prisma.highlightClip.rows).toHaveLength(1);
  });

  it('prices the pick under the plan the job was priced under, one file per shape', async () => {
    const { jobId } = await finishedJob();
    jobRow(jobId)['aspect'] = 'BOTH';

    expect((await list(jobId)).body['pickCostMicroUsd']).toBe(PICK_COST * 2);
  });
});
