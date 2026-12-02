// `GET /highlights/admin/users/:userId/usage` over HTTP through the real admin module: what one user
// made and used, with no title, URL or transcript. A plan that cannot be read is said to be unknown,
// never shown as the default plan.

import { ADMIN, ALICE, BOB, HighlightWorld } from './fixtures/highlight-world.fixture';

vi.mock('../../../../common/utilities/live-role.utility', () => ({
  currentRoleRunsHighlightEngine: () => false,
  currentRoleRunsHighlightPublishing: () => false,
}));

let world: HighlightWorld;

beforeEach(async () => {
  world = await HighlightWorld.start();
});

afterEach(async () => {
  await world.app.close();
});

function seedAliceUsage(): void {
  const now = new Date();
  world.prisma.highlightJob.add({
    id: 'job-a',
    userId: ALICE,
    status: 'RUNNING',
    createdAt: now,
    finishedAt: null,
    failureCode: null,
    currentStage: null,
    progressPercent: 10,
    platform: 'TWITCH',
    durationMs: 60_000,
    chargedMicroUsd: 5n,
    title: 'A secret title',
    sourceUrl: 'https://videos.example/secret-token',
  });
  world.prisma.highlightProviderCost.add({ jobId: 'job-a', costMicroUsd: 700n, createdAt: now });
  world.prisma.highlightProviderCost.add({
    jobId: 'someone-else',
    costMicroUsd: 9000n,
    createdAt: now,
  });
}

const path = (userId: string) => `/highlights/admin/users/${userId}/usage`;

describe('GET /highlights/admin/users/:userId/usage', () => {
  it('shows the plan, the decision, the limits and the use, without any content', async () => {
    seedAliceUsage();

    const answer = await world.call('GET', path(ALICE), { user: ADMIN });

    expect(answer.status).toBe(200);
    expect(answer.body).toMatchObject({
      userId: ALICE,
      planKnown: true,
      planSlug: 'pro',
      accessAllowed: true,
      reason: null,
      jobsUsedThisMonth: 1,
      jobsLast24Hours: 1,
      activeJobs: 1,
      probesToday: 4,
      probesPerDay: 60,
      platformCostThisMonthMicroUsd: 700,
    });
    expect(answer.body['limits']).toMatchObject({ jobsPerMonth: 80, jobsUsedThisMonth: 1 });
    expect(answer.body['recentJobs']).toEqual([expect.objectContaining({ id: 'job-a' })]);
    expect(answer.text).not.toContain('secret');
  });

  it('says the plan is unknown, never the default plan, while the account service is down', async () => {
    seedAliceUsage();
    world.entitlements.getEntitlements.mockRejectedValue(new Error('auth down'));

    const answer = await world.call('GET', path(ALICE), { user: ADMIN });

    expect(answer.status).toBe(200);
    expect(answer.body).toMatchObject({
      planKnown: false,
      planSlug: null,
      accessAllowed: null,
      limits: null,
      jobsLast24Hours: 1,
    });
  });

  it('is for administrators only and takes only a user id', async () => {
    expect((await world.call('GET', path(ALICE), { user: BOB })).status).toBe(403);
    expect((await world.call('GET', path('a%20b'), { user: ADMIN })).status).toBe(400);
  });
});
