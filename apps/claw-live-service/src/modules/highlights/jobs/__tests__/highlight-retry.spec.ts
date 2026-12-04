// ADR-270 through the real routes: which jobs say `retryable`, what the retry draft answers (and to
// whom), the style instructions of a job, and a new job taking the kept uploaded file once. Nothing
// here charges: the draft only reads, and a retry goes through the unchanged create route.

import { FeatureAccessState } from '@claw/shared-types';

import { ALICE, BOB, HighlightWorld, NOBODY } from './fixtures/highlight-world.fixture';

vi.mock('../../../../common/utilities/live-role.utility', () => ({
  currentRoleRunsHighlightEngine: () => false,
  currentRoleRunsHighlightPublishing: () => false,
}));

const SETTINGS = {
  outputLanguage: 'ar',
  aspect: 'PORTRAIT',
  clipCount: 3,
  clipMinMs: 20_000,
  clipMaxMs: 60_000,
  categories: ['BEST_SCENE', 'CLUTCH'],
  userNote: 'the final round',
  styleInstructions: 'native Egyptian Arabic,\nnot Modern Standard Arabic',
};
const MODELS = [
  { provider: 'GEMINI', model: 'a' },
  { provider: 'GEMINI', model: 'b' },
  { provider: 'OLLAMA', model: 'c' },
];
const AUTO = {
  visibility: 'PUBLIC',
  autoUpload: true,
  youtubeAccountId: 'chan1',
  madeForKids: false,
  paidPromotion: true,
  syntheticMedia: false,
  notifySubscribers: true,
};

let world: HighlightWorld;

beforeEach(async () => {
  world = await HighlightWorld.start();
  world.usePolicy({ uploadsEnabled: true });
  world.prisma.highlightYoutubeAccount.add({ id: 'chan1', userId: ALICE, status: 'ACTIVE' });
});

afterEach(async () => {
  await world.app.close();
});

function create(overrides: Record<string, unknown> = {}, key = 'k-1') {
  return world.call('POST', '/highlights/jobs', {
    user: ALICE,
    body: {
      probeToken: `probe-of-${ALICE}`,
      settings: SETTINGS,
      models: MODELS,
      publish: { visibility: 'PRIVATE', autoUpload: false },
      rights: { accepted: true, rightsVersion: 'highlight-rights-v1' },
      approvedMaxMicroUsd: 2_000_000,
      policyVersion: 1,
      ...overrides,
    },
    headers: { 'idempotency-key': key },
  });
}

async function ended(status: string, overrides: Record<string, unknown> = {}): Promise<string> {
  const answer = await create(overrides);
  expect(answer.status).toBe(201);
  const row = world.prisma.highlightJob.rows.at(-1)!;
  row['status'] = status;
  row['finishedAt'] = new Date();
  return String(answer.body['id']);
}

const draft = (jobId: string, user = ALICE) =>
  world.call('GET', `/highlights/jobs/${jobId}/retry-draft`, { user });

describe('retryable', () => {
  it.each([
    ['FAILED', true],
    ['CANCELLED', true],
    ['COMPLETED_PARTIAL', true],
    ['COMPLETED', false],
    ['QUEUED', false],
    ['RUNNING', false],
    ['PAUSED_CREDITS', false],
    ['CANCELLING', false],
  ])('a %s job says retryable %s in the list and the detail', async (status, retryable) => {
    const jobId = await ended(status);
    const detail = await world.call('GET', `/highlights/jobs/${jobId}`, { user: ALICE });
    const list = await world.call('GET', '/highlights/jobs', { user: ALICE });
    expect(detail.body['retryable']).toBe(retryable);
    expect((list.body['items'] as { retryable: boolean }[])[0]?.retryable).toBe(retryable);
  });
});

describe('style instructions', () => {
  it('are stored as one cleaned line and come back in the job', async () => {
    const answer = await create();
    expect(world.prisma.highlightJob.rows[0]?.['styleInstructions']).toBe(
      'native Egyptian Arabic, not Modern Standard Arabic',
    );
    expect((answer.body['settings'] as Record<string, unknown>)['styleInstructions']).toBe(
      'native Egyptian Arabic, not Modern Standard Arabic',
    );
  });

  it('are refused above 500 characters and store nothing', async () => {
    const answer = await create({
      settings: { ...SETTINGS, styleInstructions: 'x'.repeat(501) },
    });
    expect(answer.status).toBe(400);
    expect(world.prisma.highlightJob.rows).toHaveLength(0);
  });

  it('are optional', async () => {
    const { styleInstructions: _omitted, ...settings } = SETTINGS;
    const answer = await create({ settings });
    expect(answer.status).toBe(201);
    expect(world.prisma.highlightJob.rows[0]?.['styleInstructions']).toBeNull();
  });
});

describe('the retry draft', () => {
  it('restores a link job: watch address, settings, the picks and the upload choices', async () => {
    const jobId = await ended('FAILED', { publish: AUTO });
    const row = world.prisma.highlightJob.rows[0]!;
    // A pick that was replaced is not what the user chose.
    row['pickReplacements'] = [
      { position: 0, sequence: 1, provider: 'X', model: 'y', supportsVision: false },
    ];
    const before = world.prisma.highlightJob.rows.length;

    const answer = await draft(jobId);

    expect(answer.status).toBe(200);
    expect(answer.body).toEqual({
      sourceKind: 'LINK',
      link: 'https://videos.example/1',
      upload: null,
      settings: {
        ...SETTINGS,
        styleInstructions: 'native Egyptian Arabic, not Modern Standard Arabic',
      },
      models: MODELS,
      publish: AUTO,
    });
    expect(answer.text).not.toContain('share-token');
    expect(world.prisma.highlightJob.rows).toHaveLength(before);
    expect(world.ports.estimates.estimate).toHaveBeenCalledTimes(1);
  });

  it('has no publish choices for a job without auto-upload', async () => {
    const answer = await draft(await ended('CANCELLED'));
    expect(answer.body['publish']).toBeNull();
  });

  it('forgets a channel that was disconnected since', async () => {
    const jobId = await ended('FAILED', { publish: AUTO });
    world.prisma.highlightYoutubeAccount.rows[0]!['status'] = 'REVOKED';
    const answer = await draft(jobId);
    expect(answer.body['publish']).toMatchObject({ youtubeAccountId: null, visibility: 'PUBLIC' });
  });

  it('offers the kept uploaded file of an upload job, asked as the owner', async () => {
    const jobId = await ended('FAILED');
    Object.assign(world.prisma.highlightJob.rows[0]!, {
      sourceKind: 'UPLOAD',
      sourceUploadId: 'up1',
      watchUrl: 'upload:up1',
    });
    const upload = { id: 'up1', status: 'READY', source: { probeToken: 'fresh' } };
    world.uploads.keptViewForJob.mockResolvedValueOnce(upload);

    const answer = await draft(jobId);

    expect(answer.body).toMatchObject({ sourceKind: 'UPLOAD', link: null, upload });
    expect(world.uploads.keptViewForJob).toHaveBeenCalledWith(ALICE, jobId);
    expect(answer.text).not.toContain('upload:');
  });

  it("is a 404 for another user's id and for a job being deleted", async () => {
    const jobId = await ended('FAILED');
    const foreign = await draft(jobId, BOB);
    expect([foreign.status, foreign.body['errorCode']]).toEqual([404, 'HIGHLIGHT_NOT_FOUND']);
    world.prisma.highlightJob.rows[0]!['status'] = 'DELETING';
    expect((await draft(jobId)).status).toBe(404);
    expect(world.uploads.keptViewForJob).not.toHaveBeenCalled();
  });

  it('is refused for a job that is running or succeeded', async () => {
    const answer = await draft(await ended('COMPLETED'));
    expect([answer.status, answer.body['errorCode']]).toEqual([409, 'HIGHLIGHT_INVALID_STATE']);
  });

  it('has the same feature gate as creating', async () => {
    const jobId = await ended('FAILED');
    world.planStates.set(ALICE, FeatureAccessState.LOCKED);
    expect((await draft(jobId)).status).toBe(403);
    world.planStates.delete(ALICE);
    world.usePolicy({ killSwitch: true });
    expect((await draft(jobId)).status).toBe(403);
    world.usePolicy({});
    world.prisma.highlightJob.rows[0]!['userId'] = NOBODY;
    expect((await draft(jobId, NOBODY)).status).toBe(403);
  });
});

describe('a new job on the kept uploaded file', () => {
  function uploadProbe(): void {
    world.ports.probe.readProbeToken.mockImplementation((token: string, userId: string) =>
      token === `probe-of-${userId}`
        ? {
            userId,
            sourceUrl: 'upload:up1',
            platform: 'DISCORD',
            watchUrl: 'upload:up1',
            sourceIdentity: 'a'.repeat(64),
            durationMs: 600_000,
            title: null,
            expiresAt: new Date(Date.now() + 60_000),
            upload: { uploadId: 'up1', sizeBytes: 10 },
          }
        : null,
    );
  }

  it.each(['FAILED', 'CANCELLED', 'COMPLETED_PARTIAL'])(
    'takes the file from the %s job, once',
    async (status) => {
      uploadProbe();
      await ended(status);

      const retry = await create({}, 'k-2');
      expect(retry.status).toBe(201);
      const [first, second] = world.prisma.highlightJob.rows;
      expect([first?.['sourceUploadId'], second?.['sourceUploadId']]).toEqual([null, 'up1']);

      // A job that succeeded holds its file like a running one.
      second!['status'] = 'COMPLETED';
      const third = await create({}, 'k-3');
      expect(third.body['errorCode']).toBe('HIGHLIGHT_PROBE_TOKEN_INVALID');
    },
  );

  it('never takes the file of a job that succeeded or is still running', async () => {
    uploadProbe();
    await ended('COMPLETED');
    const retry = await create({}, 'k-2');
    expect(retry.body['errorCode']).toBe('HIGHLIGHT_PROBE_TOKEN_INVALID');
    expect(world.prisma.highlightJob.rows[0]?.['sourceUploadId']).toBe('up1');
  });

  it("never takes another user's job's file", async () => {
    uploadProbe();
    await ended('FAILED');
    world.prisma.highlightJob.rows[0]!['userId'] = BOB;
    const retry = await create({}, 'k-2');
    expect(retry.body['errorCode']).toBe('HIGHLIGHT_PROBE_TOKEN_INVALID');
    expect(world.prisma.highlightJob.rows[0]?.['sourceUploadId']).toBe('up1');
  });
});

describe('deleting a job', () => {
  it('removes its uploaded file at once', async () => {
    const jobId = await ended('FAILED');
    world.uploads.uploadOfJob.mockResolvedValueOnce('up1');
    const answer = await world.call('DELETE', `/highlights/jobs/${jobId}`, { user: ALICE });
    expect(answer.status).toBe(202);
    expect(world.uploads.remove).toHaveBeenCalledWith('up1');
  });
});

describe('the optional keep hours of the policy', () => {
  it.each([
    [0, 201],
    [72, 201],
    [73, 503],
  ])('%i hours answers %i on create', async (failedUploadRetentionHours, expected) => {
    world.usePolicy({ uploadsEnabled: true, failedUploadRetentionHours } as never);
    expect((await create()).status).toBe(expected);
  });
});
