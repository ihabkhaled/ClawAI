import { ALICE, HighlightWorld } from './fixtures/highlight-world.fixture';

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

function idsOf(body: Record<string, unknown>): unknown[] {
  return (body['items'] as Record<string, unknown>[]).map((item) => item['id']);
}

describe('GET /highlights/jobs: scope and search (ADR-237 Active/Previous tabs)', () => {
  it('scope=ACTIVE and scope=PREVIOUS split the list; unscoped keeps every non-DELETING job', async () => {
    // The pro plan allows one concurrent job, so the first job is moved out of the active
    // statuses before the second is created.
    expect((await create(ALICE, 'previous-key')).status).toBe(201);
    const [previousJob] = world.prisma.highlightJob.rows;
    previousJob!['status'] = 'COMPLETED';
    expect((await create(ALICE, 'active-key')).status).toBe(201);
    const activeJob = world.prisma.highlightJob.rows[1];
    activeJob!['status'] = 'RUNNING';

    const active = await world.call('GET', '/highlights/jobs?scope=ACTIVE', { user: ALICE });
    expect(active.status).toBe(200);
    expect(idsOf(active.body)).toEqual([activeJob!['id']]);

    const previous = await world.call('GET', '/highlights/jobs?scope=PREVIOUS', { user: ALICE });
    expect(previous.status).toBe(200);
    expect(idsOf(previous.body)).toEqual([previousJob!['id']]);

    const unscoped = await world.call('GET', '/highlights/jobs', { user: ALICE });
    expect(unscoped.status).toBe(200);
    expect(idsOf(unscoped.body)).toHaveLength(2);
  });

  it('a DELETING job is excluded from ACTIVE, PREVIOUS and the unscoped list alike', async () => {
    expect((await create(ALICE, 'deleting-key')).status).toBe(201);
    world.prisma.highlightJob.rows[0]!['status'] = 'DELETING';

    const active = await world.call('GET', '/highlights/jobs?scope=ACTIVE', { user: ALICE });
    const previous = await world.call('GET', '/highlights/jobs?scope=PREVIOUS', { user: ALICE });
    const unscoped = await world.call('GET', '/highlights/jobs', { user: ALICE });
    expect(idsOf(active.body)).toEqual([]);
    expect(idsOf(previous.body)).toEqual([]);
    expect(idsOf(unscoped.body)).toEqual([]);
  });

  it('search matches a title substring, a platform name and a status name, each exclusively', async () => {
    // The pro plan allows one concurrent job: each job is moved out of the active statuses
    // right after it is created, before the next `create` call.
    expect((await create(ALICE, 'search-title')).status).toBe(201);
    const [titleJob] = world.prisma.highlightJob.rows;
    titleJob!['status'] = 'FAILED';
    expect((await create(ALICE, 'search-platform')).status).toBe(201);
    const platformJob = world.prisma.highlightJob.rows[1];
    platformJob!['status'] = 'FAILED';
    expect((await create(ALICE, 'search-status')).status).toBe(201);
    const statusJob = world.prisma.highlightJob.rows[2];

    titleJob!['title'] = 'The Grand Finale';
    platformJob!['title'] = null;
    platformJob!['platform'] = 'YOUTUBE';
    statusJob!['title'] = null;
    statusJob!['status'] = 'COMPLETED_PARTIAL';

    const byTitle = await world.call('GET', '/highlights/jobs?search=grand', { user: ALICE });
    expect(idsOf(byTitle.body)).toEqual([titleJob!['id']]);

    const byPlatform = await world.call('GET', '/highlights/jobs?search=youtube', { user: ALICE });
    expect(idsOf(byPlatform.body)).toEqual([platformJob!['id']]);

    const byStatus = await world.call(
      'GET',
      `/highlights/jobs?search=${encodeURIComponent('completed partial')}`,
      { user: ALICE },
    );
    expect(idsOf(byStatus.body)).toEqual([statusJob!['id']]);
  });

  /** One FAILED job per row: a link on Discord, an uploaded file (stored on the same placeholder). */
  async function linkAndUpload(): Promise<{ link: unknown; upload: unknown }> {
    expect((await create(ALICE, 'discord-link')).status).toBe(201);
    const [link] = world.prisma.highlightJob.rows;
    Object.assign(link!, {
      status: 'FAILED',
      platform: 'DISCORD',
      sourceKind: 'LINK',
      title: null,
    });
    expect((await create(ALICE, 'uploaded-file')).status).toBe(201);
    const upload = world.prisma.highlightJob.rows[1];
    Object.assign(upload!, {
      status: 'COMPLETED',
      platform: 'DISCORD',
      sourceKind: 'UPLOAD',
      title: null,
    });
    return { link: link!['id'], upload: upload!['id'] };
  }

  async function search(word: string): Promise<unknown[]> {
    const found = await world.call('GET', `/highlights/jobs?search=${encodeURIComponent(word)}`, {
      user: ALICE,
    });
    expect(found.status).toBe(200);
    return idsOf(found.body);
  }

  it('a platform name never finds an uploaded file, whose stored platform is a placeholder', async () => {
    const { link } = await linkAndUpload();
    expect(await search('discord')).toEqual([link]);
  });

  it.each(['upload', 'Uploaded file', 'ملف مرفوع', 'Hochgeladene', '上传'])(
    'the upload word "%s" finds uploaded files only',
    async (word) => {
      const { upload } = await linkAndUpload();
      expect(await search(word)).toEqual([upload]);
    },
  );

  it.each(['failed', 'فشلت', 'فشل', 'Fehlgeschlagen', 'échoué', 'Ошибка', '失败'])(
    'the status word "%s" filters by that status in any app language',
    async (word) => {
      const { link } = await linkAndUpload();
      expect(await search(word)).toEqual([link]);
    },
  );

  it('no scope and no search is the pre-existing, unfiltered owner job list (regression)', async () => {
    expect((await create(ALICE, 'plain-key')).status).toBe(201);
    const plain = await world.call('GET', '/highlights/jobs', { user: ALICE });
    expect(plain.status).toBe(200);
    expect(idsOf(plain.body)).toHaveLength(1);
    expect(plain.body['nextCursor']).toBeNull();
  });
});
