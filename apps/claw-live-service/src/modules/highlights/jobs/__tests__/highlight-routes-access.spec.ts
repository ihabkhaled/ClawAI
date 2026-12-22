import {
  ADMIN,
  ALICE,
  BOB,
  HighlightWorld,
  NOBODY,
  seededPolicy,
} from './fixtures/highlight-world.fixture';
import { HIGHLIGHT_POLICY_BOUNDS } from '../../policy/constants/highlight-policy-bounds.constants';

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
  categories: ['BEST_SCENE', 'CLUTCH'],
  userNote: 'the final round',
};
const MODELS = [
  { provider: 'GEMINI', model: 'a' },
  { provider: 'GEMINI', model: 'b' },
  { provider: 'OLLAMA', model: 'c' },
];

function createBody(userId: string, overrides: Record<string, unknown> = {}) {
  return {
    probeToken: `probe-of-${userId}`,
    settings: SETTINGS,
    models: MODELS,
    publish: { visibility: 'PRIVATE', autoUpload: false },
    approvedMaxMicroUsd: 2_000_000,
    policyVersion: 1,
    ...overrides,
  };
}

let world: HighlightWorld;

beforeEach(async () => {
  world = await HighlightWorld.start();
});

afterEach(async () => {
  await world.app.close();
});

function create(userId: string, key: string, overrides: Record<string, unknown> = {}) {
  return world.call('POST', '/highlights/jobs', {
    user: userId,
    body: createBody(userId, overrides),
    headers: { 'idempotency-key': key },
  });
}

/** Alice's job, paused, with one ready clip that has files. */
async function aliceJobWithClip(): Promise<{ jobId: string; clipId: string }> {
  const created = await create(ALICE, 'seed-key');
  expect(created.status).toBe(201);
  const jobId = String(created.body['id']);
  const job = world.prisma.highlightJob.rows[0]!;
  job['status'] = 'PAUSED_CREDITS';
  job['pauseReason'] = 'CREDITS';
  world.prisma.highlightAsset.add({
    id: 'video1',
    jobId,
    kind: 'CLIP_VIDEO',
    relativePath: `clips/${jobId}/video.mp4`,
    bytes: 100n,
    job,
  });
  const clip = world.prisma.highlightClip.add({
    id: 'clip1',
    jobId,
    rank: 1,
    startMs: 0,
    endMs: 30_000,
    category: 'CLUTCH',
    status: 'READY',
    title: 'Original',
    description: 'Text',
    tags: 'a,b',
    language: 'en',
    copyVersion: 1,
    editedByUser: false,
    explanation: {},
    job,
    candidate: { finalScore: 81.4, votes: [] },
    edits: [],
    renditions: [
      {
        id: 'rendition1',
        aspect: 'PORTRAIT',
        renderVersion: 1,
        status: 'READY',
        videoAssetId: 'video1',
        thumbnailAssetId: null,
        captionsAssetId: null,
        sizeBytes: 100n,
        durationMs: 30_000,
        width: 720,
        height: 1280,
        errorCode: null,
      },
    ],
  });
  return { jobId, clipId: String(clip['id']) };
}

/** Alice's job and clip rows as text; the clip's back-reference to the job is left out. */
function snapshotOfRows(): string {
  const [job] = world.prisma.highlightJob.rows;
  const [clip] = world.prisma.highlightClip.rows;
  const { job: _backReference, ...clipColumns } = clip ?? {};
  return JSON.stringify([job, clipColumns], (_key, value: unknown) =>
    typeof value === 'bigint' ? String(value) : value,
  );
}

describe('two users: a foreign id is a 404 and changes nothing', () => {
  it('refuses every job and clip route to another user', async () => {
    const { jobId, clipId } = await aliceJobWithClip();
    const before = snapshotOfRows();
    const attempts: [string, string, unknown?][] = [
      ['GET', `/highlights/jobs/${jobId}`],
      ['GET', `/highlights/jobs/${jobId}/clips`],
      ['POST', `/highlights/jobs/${jobId}/cancel`],
      ['POST', `/highlights/jobs/${jobId}/resume`, { approvedMaxMicroUsd: 3e6, policyVersion: 1 }],
      [
        'POST',
        `/highlights/jobs/${jobId}/rights`,
        { accepted: true, rightsVersion: 'highlight-rights-v1' },
      ],
      ['DELETE', `/highlights/jobs/${jobId}`],
      ['PATCH', `/highlights/clips/${clipId}`, { copyVersion: 1, title: 'Taken over' }],
      ['DELETE', `/highlights/clips/${clipId}`],
    ];
    for (const [method, path, body] of attempts) {
      const response = await world.call(method, path, { user: BOB, body });
      expect([method, path, response.status]).toEqual([method, path, 404]);
      expect(response.body['errorCode']).toBe('HIGHLIGHT_NOT_FOUND');
    }
    const after = snapshotOfRows();
    expect(after).toBe(before);
    expect(world.ports.publications.cancelForJob).not.toHaveBeenCalled();
    expect(world.ports.publications.cancelForClip).not.toHaveBeenCalled();
    expect(world.ports.store.delete).not.toHaveBeenCalled();
    expect(world.prisma.highlightRightsAttestation.rows).toHaveLength(0);
  });

  it('lists only the caller’s own jobs and never returns the pasted source URL', async () => {
    const { jobId } = await aliceJobWithClip();
    const bobs = await world.call('GET', '/highlights/jobs', { user: BOB });
    expect(bobs.body['items']).toEqual([]);
    const own = await world.call('GET', '/highlights/jobs', { user: ALICE });
    expect(own.body['items']).toHaveLength(1);
    const detail = await world.call('GET', `/highlights/jobs/${jobId}`, { user: ALICE });
    for (const text of [own.text, detail.text]) {
      expect(text).not.toContain('share-token');
      expect(text).not.toContain('sourceUrl');
    }
    const clips = await world.call('GET', `/highlights/jobs/${jobId}/clips`, { user: ALICE });
    expect(clips.status).toBe(200);
    expect(clips.body['items']).toEqual([expect.objectContaining({ id: 'clip1', score: 81 })]);
  });

  it('keeps idempotency keys, probe tokens and channels per user', async () => {
    const alice = await create(ALICE, 'same-key');
    const bob = await create(BOB, 'same-key');
    expect([alice.status, bob.status]).toEqual([201, 201]);
    expect(bob.body['id']).not.toBe(alice.body['id']);

    const stolenProbe = await create(ADMIN, 'k-probe', { probeToken: `probe-of-${ALICE}` });
    expect(stolenProbe.body['errorCode']).toBe('HIGHLIGHT_PROBE_TOKEN_INVALID');

    world.prisma.highlightYoutubeAccount.add({ id: 'chan1', userId: ALICE, status: 'ACTIVE' });
    const stolenChannel = await create(ADMIN, 'k-channel', {
      probeToken: `probe-of-${ADMIN}`,
      publish: { visibility: 'PRIVATE', autoUpload: false, youtubeAccountId: 'chan1' },
    });
    expect(stolenChannel.status).toBe(404);
    expect(stolenChannel.body['errorCode']).toBe('HIGHLIGHT_YOUTUBE_ACCOUNT_NOT_FOUND');
  });
});

describe('permissions', () => {
  // The feature permission gates new work only (highlight-feature-access.spec.ts); the config
  // answers everyone signed in, and owner reads are owner-scoped.
  it('answers the config without HIGHLIGHTS_USE and lists nothing of anybody else', async () => {
    await create(ALICE, 'owned');
    const response = await world.call('GET', '/highlights/config', { user: NOBODY });
    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ accessAllowed: false, reason: 'ROLE' });
    const jobs = await world.call('GET', '/highlights/jobs', { user: NOBODY });
    expect(jobs.body['items']).toEqual([]);
  });

  it('keeps every admin route from a normal user', async () => {
    const routes: [string, string, unknown?][] = [
      ['GET', '/highlights/admin/overview'],
      ['GET', '/highlights/admin/jobs'],
      ['POST', '/highlights/admin/jobs/job1/stop'],
      ['GET', '/highlights/admin/policy'],
      ['PUT', '/highlights/admin/policy', { baseVersion: 1, config: seededPolicy() }],
      ['POST', '/highlights/admin/policy/rollback', { version: 1 }],
    ];
    for (const [method, path, body] of routes) {
      const response = await world.call(method, path, { user: ALICE, body });
      expect([path, response.status]).toEqual([path, 403]);
    }
    expect(world.prisma.highlightPolicyVersion.rows).toHaveLength(1);
  });

  it('sends the admin editor the bounds the policy validator enforces', async () => {
    const view = await world.call('GET', '/highlights/admin/policy', { user: ADMIN });

    expect(view.body['bounds']).toEqual(HIGHLIGHT_POLICY_BOUNDS);
  });

  it('lets an admin see jobs without source or title, stop one, publish and roll back', async () => {
    const created = await create(ALICE, 'admin-view');
    const jobId = String(created.body['id']);
    const overview = await world.call('GET', '/highlights/admin/overview', { user: ADMIN });
    expect(overview.body).toMatchObject({
      queuedJobs: 1,
      policyVersion: 1,
      diskUsedBytes: 10,
      freeDiskBytes: 20,
    });
    const jobs = await world.call('GET', '/highlights/admin/jobs', { user: ADMIN });
    expect(jobs.status).toBe(200);
    expect(jobs.text).not.toContain('A talk');
    expect(jobs.text).not.toContain('videos.example');

    const stopped = await world.call('POST', `/highlights/admin/jobs/${jobId}/stop`, {
      user: ADMIN,
    });
    expect(stopped.body['status']).toBe('CANCELLING');
    const again = await world.call('POST', `/highlights/admin/jobs/${jobId}/stop`, { user: ADMIN });
    expect(again.status).toBe(200);

    const bad = await world.call('PUT', '/highlights/admin/policy', {
      user: ADMIN,
      body: { baseVersion: 1, config: { ...seededPolicy(), killSwitch: 'yes' } },
    });
    expect(bad.status).toBe(400);
    const stale = await world.call('PUT', '/highlights/admin/policy', {
      user: ADMIN,
      body: { baseVersion: 7, config: seededPolicy() },
    });
    expect(stale.body['errorCode']).toBe('HIGHLIGHT_POLICY_CHANGED');
    const saved = await world.call('PUT', '/highlights/admin/policy', {
      user: ADMIN,
      body: { baseVersion: 1, config: seededPolicy({ killSwitch: true }), note: 'stop' },
    });
    expect(saved.body).toMatchObject({ version: 2, createdBy: ADMIN, note: 'stop' });
    // The publish takes effect at once on this replica.
    const config = await world.call('GET', '/highlights/config', { user: ALICE });
    expect(config.body['featureAvailable']).toBe(false);
    const rolledBack = await world.call('POST', '/highlights/admin/policy/rollback', {
      user: ADMIN,
      body: { version: 1 },
    });
    expect(rolledBack.body['version']).toBe(3);
    expect(world.prisma.highlightPolicyVersion.rows).toHaveLength(3);
  });
});

// The picker asks the server, so it never offers a model the create call would refuse.
describe('POST /highlights/models/eligibility', () => {
  const ask = (body: unknown, user: string = ALICE) =>
    world.call('POST', '/highlights/models/eligibility', { user, body });
  const refs = (count: number) =>
    Array.from({ length: count }, (_unused, index) => ({ provider: 'A', model: `m${index}` }));

  it("answers the server's own admission for the caller, model by model", async () => {
    world.ports.models.admitPicks.mockResolvedValueOnce([
      { provider: 'A', model: 'm0', supportsVision: true, refusal: null },
      {
        provider: 'A',
        model: 'm1',
        supportsVision: false,
        refusal: 'HIGHLIGHT_MODEL_NOT_ALLOWED',
      },
    ]);

    const answer = await ask({ models: refs(2) });

    expect(answer.status).toBe(200);
    expect(answer.body).toEqual({
      models: [
        { provider: 'A', model: 'm0', supportsVision: true, refusal: null },
        {
          provider: 'A',
          model: 'm1',
          supportsVision: false,
          refusal: 'HIGHLIGHT_MODEL_NOT_ALLOWED',
        },
      ],
    });
    expect(world.ports.models.admitPicks).toHaveBeenLastCalledWith(ALICE, refs(2));
  });

  it.each([
    ['no model', { models: [] }],
    ['201 models', { models: refs(201) }],
    ['an unknown field', { models: refs(1), userId: BOB }],
    ['a model that is not a pair', { models: ['A/m0'] }],
  ])('refuses %s with 400', async (_label, body) => {
    expect((await ask(body)).status).toBe(400);
  });

  it('is new work: refused while the feature is off, and without the permission', async () => {
    expect((await ask({ models: refs(1) }, NOBODY)).body['errorCode']).toBe(
      'FEATURE_NOT_PERMITTED',
    );
    world.usePolicy({ killSwitch: true });
    expect((await ask({ models: refs(1) })).body['errorCode']).toBe('FEATURE_PLATFORM_CLOSED');
  });
});

describe('the feature gate', () => {
  it.each([{ featureEnabled: false }, { killSwitch: true }])(
    'blocks new work only with %o: reads, downloads data, edits and deletes stay',
    async (flags) => {
      const { jobId, clipId } = await aliceJobWithClip();
      world.usePolicy(flags);

      const config = await world.call('GET', '/highlights/config', { user: ALICE });
      expect(config.status).toBe(200);
      expect(config.body).toMatchObject({
        featureAvailable: false,
        planAllowed: false,
        refusal: 'HIGHLIGHT_FEATURE_DISABLED',
      });

      const blocked: [string, unknown, Record<string, string>?][] = [
        [
          '/highlights/estimates',
          { probeToken: `probe-of-${ALICE}`, settings: SETTINGS, models: MODELS },
        ],
        ['/highlights/jobs', createBody(ALICE), { 'idempotency-key': 'new-key' }],
        [`/highlights/jobs/${jobId}/resume`, { approvedMaxMicroUsd: 3e6, policyVersion: 1 }],
        [
          `/highlights/jobs/${jobId}/rights`,
          { accepted: true, rightsVersion: 'highlight-rights-v1' },
        ],
      ];
      for (const [path, body, headers] of blocked) {
        const response = await world.call('POST', path, { user: ALICE, body, headers });
        expect([path, response.status]).toEqual([path, 403]);
        expect(response.body['errorCode']).toBe('FEATURE_PLATFORM_CLOSED');
      }

      // A repeat of the create that already happened is a read, not new work.
      expect((await create(ALICE, 'seed-key')).status).toBe(201);
      for (const path of [
        '/highlights/jobs',
        `/highlights/jobs/${jobId}`,
        `/highlights/jobs/${jobId}/clips`,
      ]) {
        expect((await world.call('GET', path, { user: ALICE })).status).toBe(200);
      }
      const edited = await world.call('PATCH', `/highlights/clips/${clipId}`, {
        user: ALICE,
        body: { copyVersion: 1, title: 'Mine' },
      });
      expect(edited.status).toBe(200);
      expect(
        (await world.call('POST', `/highlights/jobs/${jobId}/cancel`, { user: ALICE })).status,
      ).toBe(200);
      expect(
        (await world.call('DELETE', `/highlights/clips/${clipId}`, { user: ALICE })).status,
      ).toBe(204);
      expect(
        (await world.call('DELETE', `/highlights/jobs/${jobId}`, { user: ALICE })).status,
      ).toBe(202);
    },
  );

  it('uses a disabled plan to block creating only', async () => {
    const { jobId } = await aliceJobWithClip();
    const config = seededPolicy();
    world.usePolicy({
      plans: { ...config.plans, pro: { ...config.plans['pro']!, enabled: false } },
    });
    const shown = await world.call('GET', '/highlights/config', { user: ALICE });
    expect(shown.body).toMatchObject({
      featureAvailable: true,
      planAllowed: false,
      refusal: 'HIGHLIGHT_PLAN_NOT_ALLOWED',
    });
    expect((await create(ALICE, 'blocked')).body['errorCode']).toBe('HIGHLIGHT_PLAN_NOT_ALLOWED');
    const estimate = await world.call('POST', '/highlights/estimates', {
      user: ALICE,
      body: { probeToken: `probe-of-${ALICE}`, settings: SETTINGS, models: MODELS },
    });
    expect(estimate.status).toBe(200);
    const resumed = await world.call('POST', `/highlights/jobs/${jobId}/resume`, {
      user: ALICE,
      body: { approvedMaxMicroUsd: 2_000_000, policyVersion: 1 },
    });
    expect(resumed.status).toBe(200);
    expect(resumed.body['status']).toBe('QUEUED');
  });

  it('fails closed on an unknown plan, a failed plan lookup and a missing policy', async () => {
    world.plans.set(ALICE, 'constructor');
    expect((await create(ALICE, 'k1')).body['errorCode']).toBe('HIGHLIGHT_PLAN_NOT_ALLOWED');
    world.plans.set(ALICE, null);
    expect((await create(ALICE, 'k2')).body['errorCode']).toBe('HIGHLIGHT_PLAN_NOT_ALLOWED');

    world.entitlements.getEntitlements.mockRejectedValue(new Error('auth down'));
    // An admin passes the permission guard without a lookup, so only the plan lookup fails here.
    const failedLookup = await create(ADMIN, 'k3', { probeToken: `probe-of-${ADMIN}` });
    expect(failedLookup.status).toBe(503);
    const blind = await world.call('GET', '/highlights/config', { user: ADMIN });
    expect(blind.body).toMatchObject({
      featureAvailable: false,
      refusal: 'HIGHLIGHT_POLICY_UNAVAILABLE',
    });

    world.prisma.highlightPolicyVersion.rows.length = 0;
    world.forgetPolicy();
    const noPolicy = await world.call('GET', '/highlights/config', { user: ADMIN });
    expect(noPolicy.status).toBe(200);
    expect(noPolicy.body).toMatchObject({ featureAvailable: false, policyVersion: 0 });
    expect(world.prisma.highlightJob.rows).toHaveLength(0);
  });
});

describe('creating a job', () => {
  it('requires an Idempotency-Key and replays it without a second job', async () => {
    const missing = await world.call('POST', '/highlights/jobs', {
      user: ALICE,
      body: createBody(ALICE),
    });
    expect(missing.body['errorCode']).toBe('HIGHLIGHT_IDEMPOTENCY_KEY_REQUIRED');

    const first = await create(ALICE, 'k');
    const replay = await create(ALICE, 'k');
    expect(replay.body['id']).toBe(first.body['id']);
    const conflict = await create(ALICE, 'k', { approvedMaxMicroUsd: 3_000_000 });
    expect(conflict.status).toBe(409);
    expect(conflict.body['errorCode']).toBe('HIGHLIGHT_IDEMPOTENCY_CONFLICT');
    expect(world.prisma.highlightJob.rows).toHaveLength(1);
  });

  it.each([
    ['HIGHLIGHT_POLICY_CHANGED', { policyVersion: 9 }],
    ['HIGHLIGHT_APPROVAL_TOO_LOW', { approvedMaxMicroUsd: 999_999 }],
    ['HIGHLIGHT_APPROVAL_TOO_HIGH', { approvedMaxMicroUsd: 100_000_001 }],
    ['HIGHLIGHT_SETTINGS_INVALID', { settings: { ...SETTINGS, clipCount: 21 } }],
    ['HIGHLIGHT_MODELS_INVALID', { models: [MODELS[0], MODELS[0], MODELS[1]] }],
    [
      'HIGHLIGHT_RIGHTS_VERSION_STALE',
      { rights: { accepted: true, rightsVersion: 'highlight-rights-v0' } },
    ],
    ['HIGHLIGHT_RIGHTS_REQUIRED', { publish: { visibility: 'PRIVATE', autoUpload: true } }],
  ])('refuses with %s and stores nothing', async (code, overrides) => {
    const response = await create(ALICE, 'k', overrides);
    expect(response.body['errorCode']).toBe(code);
    expect(world.prisma.highlightJob.rows).toHaveLength(0);
  });

  it('enforces the concurrency, daily and monthly limits, counting deleted jobs', async () => {
    expect((await create(ALICE, 'one')).status).toBe(201);
    const second = await create(ALICE, 'two');
    expect(second.status).toBe(429);
    expect(second.body['errorCode']).toBe('HIGHLIGHT_CONCURRENCY_LIMIT');

    world.prisma.highlightJob.rows[0]!['status'] = 'COMPLETED';
    for (const jobId of ['gone1', 'gone2']) {
      world.prisma.highlightTombstone.add({ jobId, userId: ALICE, jobCreatedAt: new Date() });
    }
    expect((await create(ALICE, 'three')).body['errorCode']).toBe('HIGHLIGHT_DAILY_JOB_LIMIT');
  });

  it('records the attestation with a hashed source and no URL', async () => {
    const response = await create(ALICE, 'k', {
      rights: { accepted: true, rightsVersion: 'highlight-rights-v1' },
    });
    expect(response.status).toBe(201);
    const [attestation] = world.prisma.highlightRightsAttestation.rows;
    expect(attestation).toMatchObject({ userId: ALICE, stage: 'CREATE' });
    expect(String(attestation?.['sourceHash'])).toMatch(/^[\da-f]{64}$/u);
  });
});

describe('what counts against the monthly limit', () => {
  beforeEach(() => {
    const config = seededPolicy();
    world.usePolicy({
      plans: { ...config.plans, pro: { ...config.plans['pro']!, jobsPerDay: 5, jobsPerMonth: 1 } },
    });
  });

  /** Alice's one earlier job of this month, ended as `change` says. */
  async function earlierJob(change: Record<string, unknown>): Promise<void> {
    expect((await create(ALICE, 'earlier')).status).toBe(201);
    Object.assign(world.prisma.highlightJob.rows[0]!, change);
  }

  async function nextCode(): Promise<unknown> {
    const next = await create(ALICE, 'next');
    return next.status === 201 ? null : next.body['errorCode'];
  }

  async function usedThisMonth(): Promise<unknown> {
    const shown = await world.call('GET', '/highlights/config', { user: ALICE });
    return (shown.body['limits'] as Record<string, unknown>)['jobsUsedThisMonth'];
  }

  it.each([
    'HIGHLIGHT_MODEL_QUORUM',
    'HIGHLIGHT_STAGE_FAILED',
    'HIGHLIGHT_NO_CLIPS',
    'HIGHLIGHT_POISON',
    'HIGHLIGHT_RENDER_FAILED',
    'HIGHLIGHT_SOURCE_SERVER_BLOCKED',
    'HIGHLIGHT_SOURCE_NOT_FOUND',
    'HIGHLIGHT_SOURCE_LOGIN_REQUIRED',
    'HIGHLIGHT_SOURCE_FAILED',
    'SOMETHING_NOBODY_CLASSIFIED',
  ])('does not count a job that failed with %s: our fault, or unknown', async (failureCode) => {
    await earlierJob({ status: 'FAILED', failureCode });

    expect(await usedThisMonth()).toBe(0);
    expect(await nextCode()).toBeNull();
  });

  it.each([
    'HIGHLIGHT_SOURCE_IS_LIVE',
    'HIGHLIGHT_SOURCE_UPCOMING',
    'HIGHLIGHT_SOURCE_STILL_PROCESSING',
    'HIGHLIGHT_SOURCE_ENCRYPTED',
    'HIGHLIGHT_SOURCE_NO_VIDEO',
    'HIGHLIGHT_SOURCE_TOO_LONG',
    'HIGHLIGHT_SOURCE_TOO_LARGE',
    'HIGHLIGHT_SOURCE_EXPIRED',
  ])('counts a job that failed with %s: clearly the caller', async (failureCode) => {
    await earlierJob({ status: 'FAILED', failureCode });

    expect(await usedThisMonth()).toBe(1);
    expect(await nextCode()).toBe('HIGHLIGHT_MONTHLY_JOB_LIMIT');
  });

  it.each(['COMPLETED', 'COMPLETED_PARTIAL', 'CANCELLED'])('counts a %s job', async (status) => {
    await earlierJob({ status, failureCode: null });

    expect(await nextCode()).toBe('HIGHLIGHT_MONTHLY_JOB_LIMIT');
  });

  it('keeps a deleted failed job out, also while it is only marked for deletion', async () => {
    await earlierJob({ status: 'DELETING', failureCode: 'HIGHLIGHT_MODEL_QUORUM' });
    expect(await usedThisMonth()).toBe(0);

    world.prisma.highlightJob.rows.length = 0;
    world.prisma.highlightTombstone.add({
      jobId: 'gone',
      userId: ALICE,
      jobCreatedAt: new Date(),
      failureCode: 'HIGHLIGHT_MODEL_QUORUM',
    });

    expect(await usedThisMonth()).toBe(0);
    expect(await nextCode()).toBeNull();
  });

  it.each([null, 'HIGHLIGHT_SOURCE_TOO_LONG'])(
    'counts a deleted job whose tombstone says %s',
    async (failureCode) => {
      world.prisma.highlightTombstone.add({
        jobId: 'gone',
        userId: ALICE,
        jobCreatedAt: new Date(),
        failureCode,
      });

      expect(await nextCode()).toBe('HIGHLIGHT_MONTHLY_JOB_LIMIT');
    },
  );

  it('still counts every job against the daily limit, so abuse stays bounded', async () => {
    for (let index = 0; index < 5; index += 1) {
      world.prisma.highlightTombstone.add({
        jobId: `ours-${String(index)}`,
        userId: ALICE,
        jobCreatedAt: new Date(),
        failureCode: 'HIGHLIGHT_MODEL_QUORUM',
      });
    }

    expect(await nextCode()).toBe('HIGHLIGHT_DAILY_JOB_LIMIT');
  });
});

describe('cancelling a job', () => {
  it('stops the uploads of its clips', async () => {
    const { jobId } = await aliceJobWithClip();

    const cancelled = await world.call('POST', `/highlights/jobs/${jobId}/cancel`, { user: ALICE });

    expect(cancelled.status).toBe(200);
    expect(world.ports.publications.cancelForJob).toHaveBeenCalledWith(jobId);
  });

  it('still cancels when the uploads cannot be stopped, and a repeat stops them again', async () => {
    const { jobId } = await aliceJobWithClip();
    world.ports.publications.cancelForJob.mockRejectedValueOnce(new Error('youtube down'));

    const first = await world.call('POST', `/highlights/jobs/${jobId}/cancel`, { user: ALICE });
    const repeat = await world.call('POST', `/highlights/jobs/${jobId}/cancel`, { user: ALICE });

    expect([first.status, repeat.status]).toEqual([200, 200]);
    expect(world.prisma.highlightJob.rows[0]?.['status']).toBe('CANCELLING');
    expect(world.ports.publications.cancelForJob).toHaveBeenCalledTimes(2);
  });

  it('stops no upload of a job that cannot be cancelled', async () => {
    const { jobId } = await aliceJobWithClip();
    world.prisma.highlightJob.rows[0]!['status'] = 'COMPLETED';

    const refused = await world.call('POST', `/highlights/jobs/${jobId}/cancel`, { user: ALICE });

    expect(refused.status).toBe(409);
    expect(world.ports.publications.cancelForJob).not.toHaveBeenCalled();
  });
});

describe('stage views', () => {
  it('shows a stage error code only on a FAILED stage', async () => {
    const { jobId } = await aliceJobWithClip();
    const run = (stage: string, status: string) => ({
      stage,
      status,
      unitsTotal: 2,
      unitsDone: 1,
      errorCode: 'HIGHLIGHT_MODEL_UNAVAILABLE',
      startedAt: new Date(),
      finishedAt: null,
    });
    world.prisma.highlightJob.rows[0]!['stageRuns'] = [
      run('ACQUIRE', 'RUNNING'),
      run('TRANSCRIBE', 'DEGRADED'),
      run('OBSERVE', 'FAILED'),
    ];

    const shown = await world.call('GET', `/highlights/jobs/${jobId}`, { user: ALICE });

    expect(shown.body['stages']).toMatchObject([
      { stage: 'ACQUIRE', errorCode: null },
      { stage: 'TRANSCRIBE', errorCode: null },
      { stage: 'OBSERVE', errorCode: 'HIGHLIGHT_MODEL_UNAVAILABLE' },
    ]);
  });
});

describe('deleting', () => {
  it('is a 202 that repeats, also after the job is gone, and 404 for anybody else', async () => {
    const { jobId } = await aliceJobWithClip();
    expect((await world.call('DELETE', `/highlights/jobs/${jobId}`, { user: ALICE })).status).toBe(
      202,
    );
    expect(world.prisma.highlightJob.rows[0]?.['status']).toBe('DELETING');
    expect((await world.call('DELETE', `/highlights/jobs/${jobId}`, { user: ALICE })).status).toBe(
      202,
    );
    expect((await world.call('GET', `/highlights/jobs/${jobId}`, { user: ALICE })).status).toBe(
      404,
    );

    world.prisma.highlightJob.rows.length = 0;
    world.prisma.highlightTombstone.add({ jobId, userId: ALICE, jobCreatedAt: new Date() });
    expect((await world.call('DELETE', `/highlights/jobs/${jobId}`, { user: ALICE })).status).toBe(
      202,
    );
    expect((await world.call('DELETE', `/highlights/jobs/${jobId}`, { user: BOB })).status).toBe(
      404,
    );
  });

  it('cancels a clip’s waiting TikTok posts, and deletes nothing when that fails', async () => {
    const { clipId } = await aliceJobWithClip();
    world.ports.tiktok.cancelForClip.mockRejectedValueOnce(new Error('db down'));
    const failed = await world.call('DELETE', `/highlights/clips/${clipId}`, { user: ALICE });
    expect(failed.status).toBe(500);
    expect(world.prisma.highlightClip.rows[0]?.['status']).toBe('READY');

    await world.call('DELETE', `/highlights/clips/${clipId}`, { user: ALICE });
    expect(world.ports.tiktok.cancelForClip).toHaveBeenLastCalledWith(clipId);
  });

  it('cancels a job’s waiting TikTok posts when the job is deleted, also if YouTube fails', async () => {
    const { jobId } = await aliceJobWithClip();
    world.ports.publications.cancelForJob.mockRejectedValueOnce(new Error('youtube down'));

    await world.call('DELETE', `/highlights/jobs/${jobId}`, { user: ALICE });

    expect(world.ports.tiktok.cancelForJob).toHaveBeenCalledWith(jobId);
  });

  it('stops a clip’s uploads before wiping its text and files', async () => {
    const { clipId } = await aliceJobWithClip();
    world.ports.publications.cancelForClip.mockRejectedValueOnce(new Error('youtube down'));
    const failed = await world.call('DELETE', `/highlights/clips/${clipId}`, { user: ALICE });
    expect(failed.status).toBe(500);
    expect(world.prisma.highlightClip.rows[0]?.['status']).toBe('READY');

    const done = await world.call('DELETE', `/highlights/clips/${clipId}`, { user: ALICE });
    expect(done.status).toBe(204);
    expect(world.prisma.highlightClip.rows[0]).toMatchObject({
      status: 'DELETED',
      title: '',
      description: '',
      tags: '',
    });
    expect(world.ports.store.delete).toHaveBeenCalledTimes(1);
    const repeat = await world.call('DELETE', `/highlights/clips/${clipId}`, { user: ALICE });
    expect(repeat.status).toBe(204);
  });

  it('refuses a stale clip edit and hostile clip text', async () => {
    const { clipId } = await aliceJobWithClip();
    const stale = await world.call('PATCH', `/highlights/clips/${clipId}`, {
      user: ALICE,
      body: { copyVersion: 4, title: 'x' },
    });
    expect(stale.body['errorCode']).toBe('HIGHLIGHT_CLIP_VERSION_CONFLICT');
    const markup = await world.call('PATCH', `/highlights/clips/${clipId}`, {
      user: ALICE,
      body: { copyVersion: 1, description: '<script>' },
    });
    expect(markup.body['errorCode']).toBe('HIGHLIGHT_CLIP_TEXT_INVALID');
    const unknownField = await world.call('PATCH', `/highlights/clips/${clipId}`, {
      user: ALICE,
      body: { copyVersion: 1, status: 'READY' },
    });
    expect(unknownField.status).toBe(400);
  });
});
