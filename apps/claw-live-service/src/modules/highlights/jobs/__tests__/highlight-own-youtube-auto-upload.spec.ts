import { ALICE, HighlightWorld } from './fixtures/highlight-world.fixture';

vi.mock('../../../../common/utilities/live-role.utility', () => ({
  currentRoleRunsHighlightEngine: () => false,
  currentRoleRunsHighlightPublishing: () => false,
}));

// ADR-260: the auto-upload choice at creation is allowed for a YouTube link when the publishing package
// says the user has a working connected channel. The owner of the video is proven when the job finishes.

const SETTINGS = {
  outputLanguage: 'en',
  aspect: 'PORTRAIT',
  clipCount: 3,
  clipMinMs: 20_000,
  clipMaxMs: 60_000,
  categories: ['BEST_SCENE'],
};
const MODELS = [
  { provider: 'GEMINI', model: 'a' },
  { provider: 'GEMINI', model: 'b' },
  { provider: 'OLLAMA', model: 'c' },
];
const AUTO_PUBLISH = {
  visibility: 'PRIVATE',
  autoUpload: true,
  youtubeAccountId: 'chan1',
  madeForKids: false,
  paidPromotion: false,
  syntheticMedia: false,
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

/** The probe token names a YOUTUBE source (platform and address as the probe stores them). */
function probeOf(platform: string): void {
  world.ports.probe.readProbeToken.mockImplementation((token: string, userId: string) =>
    token === `probe-of-${userId}`
      ? {
          userId,
          sourceUrl: 'https://www.youtube.com/watch?v=aaaaaaaaaaa&si=share-token',
          platform,
          watchUrl: 'https://www.youtube.com/watch?v=aaaaaaaaaaa',
          sourceIdentity: `${platform.toLowerCase()}:aaaaaaaaaaa`,
          durationMs: 600_000,
          title: 'A talk',
          expiresAt: new Date(Date.now() + 60_000),
        }
      : null,
  );
}

function create(publish: Record<string, unknown> = AUTO_PUBLISH) {
  return world.call('POST', '/highlights/jobs', {
    user: ALICE,
    body: {
      probeToken: `probe-of-${ALICE}`,
      settings: SETTINGS,
      models: MODELS,
      publish,
      rights: { accepted: true, rightsVersion: 'highlight-rights-v1' },
      approvedMaxMicroUsd: 2_000_000,
      policyVersion: 1,
    },
    headers: { 'idempotency-key': 'k-auto' },
  });
}

describe('auto-upload chosen at creation for a YouTube link', () => {
  it('is accepted when the publishing package offers it for the own channel', async () => {
    probeOf('YOUTUBE');

    const answer = await create();

    expect(answer.status).toBe(201);
    expect(world.prisma.highlightJob.rows[0]).toMatchObject({
      autoUpload: true,
      youtubeAccountId: 'chan1',
      visibility: 'PRIVATE',
    });
    expect(world.ports.publications.availability).toHaveBeenCalledWith({
      userId: ALICE,
      sourcePlatform: 'YOUTUBE',
      ownJob: true,
    });
  });

  it('stays refused (SOURCE_FORBIDDEN) when the user has no working channel', async () => {
    probeOf('YOUTUBE');
    world.ports.publications.availability.mockResolvedValueOnce('SOURCE_IS_YOUTUBE');

    const answer = await create();

    expect(answer.body['errorCode']).toBe('HIGHLIGHT_YOUTUBE_SOURCE_FORBIDDEN');
    expect(world.prisma.highlightJob.rows).toHaveLength(0);
  });

  it('is refused when the named channel is not the caller own', async () => {
    probeOf('YOUTUBE');

    const answer = await create({ ...AUTO_PUBLISH, youtubeAccountId: 'someone-elses' });

    expect(answer.body['errorCode']).toBe('HIGHLIGHT_YOUTUBE_ACCOUNT_NOT_FOUND');
    expect(world.prisma.highlightJob.rows).toHaveLength(0);
  });

  it('is refused when the channel must be connected again', async () => {
    probeOf('YOUTUBE');
    world.prisma.highlightYoutubeAccount.rows[0]!['status'] = 'REAUTH_REQUIRED';

    const answer = await create();

    expect(answer.body['errorCode']).toBe('HIGHLIGHT_YOUTUBE_REAUTH_REQUIRED');
  });

  it('is refused without the rights attestation and the three declarations, as for any source', async () => {
    probeOf('YOUTUBE');

    const answer = await create({ ...AUTO_PUBLISH, madeForKids: null });

    expect(answer.body['errorCode']).toBe('HIGHLIGHT_YOUTUBE_DECLARATIONS_REQUIRED');
  });

  it('is refused when the policy switches uploads off', async () => {
    probeOf('YOUTUBE');
    world.usePolicy({ uploadsEnabled: false });

    const answer = await create();

    expect(answer.body['errorCode']).toBe('HIGHLIGHT_YOUTUBE_UPLOADS_DISABLED');
  });

  it('asks the package without the own-channel rule for a source filed under another platform', async () => {
    probeOf('VIMEO');

    const answer = await create();

    // Not a YouTube source by platform: the package decides, as for any other source.
    expect(answer.status).toBe(201);
    expect(world.ports.publications.availability).toHaveBeenCalledWith({
      userId: ALICE,
      sourcePlatform: 'VIMEO',
      ownJob: false,
    });
  });

  it('does not change a source that is not YouTube', async () => {
    const answer = await create();

    expect(answer.status).toBe(201);
    expect(world.ports.publications.availability).toHaveBeenCalledWith({
      userId: ALICE,
      sourcePlatform: 'VIMEO',
      ownJob: false,
    });
  });
});

describe('the job page of an auto-upload that sent nothing', () => {
  async function detail(): Promise<Record<string, unknown>> {
    probeOf('YOUTUBE');
    const created = await create();
    expect(created.status).toBe(201);
    return world
      .call('GET', `/highlights/jobs/${String(created.body['id'])}`, { user: ALICE })
      .then((answer) => answer.body);
  }

  it('says nothing while no reason was kept', async () => {
    expect((await detail())['autoUploadNote'] ?? null).toBeNull();
  });

  it('carries the kept reason as an existing error code', async () => {
    probeOf('YOUTUBE');
    const created = await create();
    world.prisma.highlightJob.rows[0]!['autoUploadNote'] = 'HIGHLIGHT_YOUTUBE_SOURCE_NOT_OWNED';

    const answer = await world.call('GET', `/highlights/jobs/${String(created.body['id'])}`, {
      user: ALICE,
    });

    expect(answer.body['autoUploadNote']).toBe('HIGHLIGHT_YOUTUBE_SOURCE_NOT_OWNED');
  });

  it('never carries a text that is not an error code', async () => {
    probeOf('YOUTUBE');
    const created = await create();
    world.prisma.highlightJob.rows[0]!['autoUploadNote'] = 'https://stray.example/leak';

    const answer = await world.call('GET', `/highlights/jobs/${String(created.body['id'])}`, {
      user: ALICE,
    });

    expect(answer.body['autoUploadNote'] ?? null).toBeNull();
    expect(answer.text).not.toContain('stray.example');
  });
});
