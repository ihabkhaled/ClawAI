// Highlight Studio behind the feature-access rule (design 19, owner answers 2026-11-30): new work
// needs the platform switches on and, for a non-administrator, both the role permission and the plan
// state ENABLED. People keep and manage what they made. The real control modules run over HTTP.

import { FeatureAccessState } from '@claw/shared-types';

import { ADMIN, ALICE, HighlightWorld, seededPolicy } from './fixtures/highlight-world.fixture';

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

function createBody(userId: string) {
  return {
    probeToken: `probe-of-${userId}`,
    settings: SETTINGS,
    models: MODELS,
    publish: { visibility: 'PRIVATE', autoUpload: false },
    approvedMaxMicroUsd: 2_000_000,
    policyVersion: 1,
  };
}

const create = (user: string, key: string) =>
  world.call('POST', '/highlights/jobs', {
    user,
    body: createBody(user),
    headers: { 'idempotency-key': key },
  });

/** Alice's paused job, made while she still had access. */
async function aliceJob(): Promise<string> {
  const created = await create(ALICE, 'before');
  expect(created.status).toBe(201);
  Object.assign(world.prisma.highlightJob.rows[0]!, { status: 'PAUSED_CREDITS' });
  return String(created.body['id']);
}

function newWork(jobId: string): Array<[string, unknown, Record<string, string>?]> {
  return [
    [
      '/highlights/estimates',
      { probeToken: `probe-of-${ALICE}`, settings: SETTINGS, models: MODELS },
    ],
    ['/highlights/models/eligibility', { models: [MODELS[0]] }],
    ['/highlights/jobs', createBody(ALICE), { 'idempotency-key': 'after' }],
    [`/highlights/jobs/${jobId}/resume`, { approvedMaxMicroUsd: 2_000_000, policyVersion: 1 }],
    [`/highlights/jobs/${jobId}/continue`, {}],
    [`/highlights/jobs/${jobId}/rights`, { accepted: true, rightsVersion: 'highlight-rights-v1' }],
  ];
}

const refusals: Array<[string, () => void, number, string, string | null]> = [
  [
    'the role does not grant it',
    () => world.withoutPermission.add(ALICE),
    403,
    'FEATURE_NOT_PERMITTED',
    'ROLE',
  ],
  [
    'the plan locks it',
    () => world.planStates.set(ALICE, FeatureAccessState.LOCKED),
    403,
    'FEATURE_NOT_IN_PLAN',
    'PLAN_LOCKED',
  ],
  [
    'the plan hides it',
    () => world.planStates.set(ALICE, FeatureAccessState.HIDDEN),
    403,
    'FEATURE_NOT_IN_PLAN',
    'PLAN_HIDDEN',
  ],
  [
    'the account service is down',
    () => world.entitlements.getEntitlements.mockRejectedValue(new Error('auth down')),
    503,
    'FEATURE_ACCESS_UNAVAILABLE',
    null,
  ],
];

describe.each(refusals)('when %s', (_name, refuse, status, errorCode, reason) => {
  it('refuses all new work and keeps the user’s own content usable', async () => {
    const jobId = await aliceJob();
    refuse();

    for (const [path, body, headers] of newWork(jobId)) {
      const answer = await world.call('POST', path, { user: ALICE, body, headers });
      expect([path, answer.status, answer.body['errorCode']]).toEqual([path, status, errorCode]);
    }
    expect(world.prisma.highlightJob.rows).toHaveLength(1);
    expect(world.prisma.highlightRightsAttestation.rows).toHaveLength(0);

    for (const path of ['/highlights/jobs', `/highlights/jobs/${jobId}`]) {
      expect([path, (await world.call('GET', path, { user: ALICE })).status]).toEqual([path, 200]);
    }
    expect(
      (await world.call('GET', `/highlights/jobs/${jobId}/clips`, { user: ALICE })).status,
    ).toBe(200);
    expect(
      (await world.call('POST', `/highlights/jobs/${jobId}/cancel`, { user: ALICE })).status,
    ).toBe(200);
    expect((await world.call('DELETE', `/highlights/jobs/${jobId}`, { user: ALICE })).status).toBe(
      202,
    );
  });

  it('still answers the config', async () => {
    refuse();
    const config = await world.call('GET', '/highlights/config', { user: ALICE });

    expect(config.status).toBe(200);
    expect(config.body).toMatchObject({ planAllowed: false, accessAllowed: false, reason });
  });
});

describe('the config of an allowed caller', () => {
  it('says access is allowed', async () => {
    const config = await world.call('GET', '/highlights/config', { user: ALICE });
    expect(config.body).toMatchObject({
      featureAvailable: true,
      accessAllowed: true,
      reason: null,
      planAllowed: true,
      refusal: null,
    });
  });

  it('says the platform is closed, to an administrator too', async () => {
    world.usePolicy({ featureEnabled: false });
    const config = await world.call('GET', '/highlights/config', { user: ADMIN });
    expect(config.body).toMatchObject({
      featureAvailable: false,
      accessAllowed: false,
      reason: 'PLATFORM_CLOSED',
      refusal: 'HIGHLIGHT_FEATURE_DISABLED',
    });
  });
});

describe('administrators', () => {
  it('work whatever their role grants or their plan says', async () => {
    world.withoutPermission.add(ADMIN);
    world.planStates.set(ADMIN, FeatureAccessState.HIDDEN);
    expect((await create(ADMIN, 'admin-key')).status).toBe(201);
  });
});

// `plans[slug].enabled` is retired in favour of the plan state. It stays in the policy so an older
// server reads every version, and it may only refuse, so the order "switch the plan off first, then
// publish the flag true" never opens anything by itself.
describe('the retired plans[slug].enabled flag', () => {
  const withFlag = (enabled: boolean) => {
    const config = seededPolicy();
    world.usePolicy({
      plans: { ...config.plans, pro: { ...config.plans['pro']!, enabled } },
    });
  };

  it('never grants: a plan the account service refuses stays refused with the flag true', async () => {
    withFlag(true);
    world.planStates.set(ALICE, FeatureAccessState.HIDDEN);
    expect((await create(ALICE, 'k')).body['errorCode']).toBe('FEATURE_NOT_IN_PLAN');
  });

  it('still refuses creating while it is false, until it is published true', async () => {
    withFlag(false);
    expect((await create(ALICE, 'k')).body['errorCode']).toBe('HIGHLIGHT_PLAN_NOT_ALLOWED');
    withFlag(true);
    expect((await create(ALICE, 'k2')).status).toBe(201);
  });
});
