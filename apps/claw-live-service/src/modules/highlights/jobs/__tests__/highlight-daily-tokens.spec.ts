// ADR-257 through the real routes: a user's token allowance decides whether a job starts and whether
// a job paused on it continues. The control modules run for real over HTTP; only auth's answer
// (the user's windows) and the token meter are faked.
import { HttpException } from '@nestjs/common';
import type { PaygMayStartResult, PaygMeter } from '@claw/shared-entitlements';
import { BillingErrorCode, QuotaWindow } from '@claw/shared-types';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { HighlightStartGateManager } from '../../billing/managers/highlight-start-gate.manager';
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
  categories: ['BEST_SCENE', 'CLUTCH'],
  userNote: '',
};
const MODELS = [
  { provider: 'GEMINI', model: 'a' },
  { provider: 'GEMINI', model: 'b' },
  { provider: 'OLLAMA', model: 'c' },
];

const quota = (used: number, extra: Record<string, unknown> = {}): unknown => ({
  dailyLimit: 100_000,
  used,
  remaining: Math.max(0, 100_000 - used),
  unlimited: false,
  adminBypass: false,
  windows: [{ window: QuotaWindow.DAY, limit: 100_000, used }],
  ...extra,
});

let world: HighlightWorld;

beforeEach(async () => {
  world = await HighlightWorld.start();
});

afterEach(async () => {
  await world.app.close();
});

const body = (userId: string): Record<string, unknown> => ({
  probeToken: `probe-of-${userId}`,
  settings: SETTINGS,
  models: MODELS,
  publish: { visibility: 'PRIVATE', autoUpload: false },
  approvedMaxMicroUsd: 2_000_000,
  policyVersion: 1,
});

const create = (userId: string, key: string) =>
  world.call('POST', '/highlights/jobs', {
    user: userId,
    body: body(userId),
    headers: { 'idempotency-key': key },
  });

describe('a new job needs room in the daily token window', () => {
  it('shows the expected tokens on the estimate, a figure and never a price', async () => {
    world.quotas.set(ALICE, quota(10));
    const estimate = await world.call('POST', '/highlights/estimates', {
      user: ALICE,
      body: {
        probeToken: `probe-of-${ALICE}`,
        settings: SETTINGS,
        models: MODELS,
      },
    });
    expect(estimate.status).toBe(200);
    expect(estimate.body['dailyTokensEstimate']).toBe(120_000);
  });

  it.each([
    ['an empty day', quota(100_000)],
    ['a day with less than a useful reply left', quota(99_950)],
    [
      'a full week with room on the day',
      quota(10, {
        windows: [
          { window: QuotaWindow.DAY, limit: 100_000, used: 10 },
          { window: QuotaWindow.WEEK, limit: 200_000, used: 200_000 },
        ],
      }),
    ],
    [
      'a window switched off',
      quota(0, { dailyLimit: 0, windows: [{ window: QuotaWindow.DAY, limit: 0, used: 0 }] }),
    ],
  ])('refuses to start on %s, with a 409 and nothing created', async (_label, windows) => {
    world.quotas.set(ALICE, windows);
    const refused = await create(ALICE, 'key-empty');
    expect(refused.status).toBe(409);
    expect(refused.body['errorCode']).toBe('HIGHLIGHT_DAILY_TOKENS_EXHAUSTED');
    expect(world.prisma.highlightJob.rows).toHaveLength(0);
    const estimate = await world.call('POST', '/highlights/estimates', {
      user: ALICE,
      body: { probeToken: `probe-of-${ALICE}`, settings: SETTINGS, models: MODELS },
    });
    expect(estimate.status).toBe(409);
    expect(estimate.body['errorCode']).toBe('HIGHLIGHT_DAILY_TOKENS_EXHAUSTED');
  });

  it('starts with room, with an unlimited plan and for an administrator on an empty day', async () => {
    world.quotas.set(ALICE, quota(50_000));
    expect((await create(ALICE, 'key-room')).status).toBe(201);
    world.quotas.set(BOB, quota(0, { unlimited: true, dailyLimit: 0 }));
    expect((await create(BOB, 'key-unlimited')).status).toBe(201);
  });

  it('is not fooled by an answer with no quota at all: the hold before each call still decides', async () => {
    expect((await create(ALICE, 'key-none')).status).toBe(201);
  });

  it('asks the money limit once for a new job, and creates nothing when it refuses', async () => {
    world.startGate.assertMayStart.mockRejectedValueOnce(
      new HttpException({ errorCode: 'PROVIDER_COST_BUDGET_EXCEEDED' }, 402),
    );
    const refused = await create(ALICE, 'key-money');
    expect(refused.status).toBe(402);
    expect(refused.body['errorCode']).toBe('PROVIDER_COST_BUDGET_EXCEEDED');
    expect(world.prisma.highlightJob.rows).toHaveLength(0);
    expect((await create(ALICE, 'key-money')).status).toBe(201);
    expect((await create(ALICE, 'key-money')).status).toBe(201);
    // The repeat of an accepted request returns its job without asking again.
    expect(world.startGate.assertMayStart.mock.calls).toEqual([[ALICE], [ALICE]]);
  });

  it('lets a repeat of an accepted request return its job even when the day has since run out', async () => {
    world.quotas.set(ALICE, quota(0));
    const first = await create(ALICE, 'key-replay');
    expect(first.status).toBe(201);
    world.quotas.set(ALICE, quota(100_000));
    const again = await create(ALICE, 'key-replay');
    expect(again.status).toBe(201);
    expect(again.body['id']).toBe(first.body['id']);
    expect(world.prisma.highlightJob.rows).toHaveLength(1);
  });
});

describe('a job paused on the token window resumes only when there is room', () => {
  async function pausedJob(reason: 'TOKENS' | 'CREDITS'): Promise<string> {
    world.quotas.set(ALICE, quota(0));
    const created = await create(ALICE, `key-${reason}`);
    const job = world.prisma.highlightJob.rows[0]!;
    job['status'] = 'PAUSED_CREDITS';
    job['pauseReason'] = reason;
    return String(created.body['id']);
  }

  const resume = (userId: string, jobId: string) =>
    world.call('POST', `/highlights/jobs/${jobId}/resume`, {
      user: userId,
      body: { approvedMaxMicroUsd: 2_000_000, policyVersion: 1 },
    });

  it('shows TOKENS as the reason', async () => {
    const jobId = await pausedJob('TOKENS');
    const view = await world.call('GET', `/highlights/jobs/${jobId}`, { user: ALICE });
    expect(view.body['pauseReason']).toBe('TOKENS');
  });

  it('refuses a resume on an empty day with a 409 and leaves the job paused', async () => {
    const jobId = await pausedJob('TOKENS');
    world.quotas.set(ALICE, quota(100_000));
    const refused = await resume(ALICE, jobId);
    expect(refused.status).toBe(409);
    expect(refused.body['errorCode']).toBe('HIGHLIGHT_DAILY_TOKENS_EXHAUSTED');
    expect(world.prisma.highlightJob.rows[0]!['status']).toBe('PAUSED_CREDITS');
  });

  it('resumes once the window has room, keeping the approval and what the job already did', async () => {
    const jobId = await pausedJob('TOKENS');
    const before = world.prisma.highlightJob.rows[0]!['chargedMicroUsd'];
    world.quotas.set(ALICE, quota(1_000));
    const resumed = await resume(ALICE, jobId);
    expect(resumed.status).toBe(200);
    expect(resumed.body['pauseReason']).toBeNull();
    expect(world.prisma.highlightJob.rows[0]!['chargedMicroUsd']).toBe(before);
  });

  it('does not hold a job paused for the wallet back on the token window', async () => {
    const jobId = await pausedJob('CREDITS');
    world.quotas.set(ALICE, quota(100_000));
    expect((await resume(ALICE, jobId)).status).toBe(200);
  });

  it("never resumes, or reveals, another user's job", async () => {
    const jobId = await pausedJob('TOKENS');
    world.quotas.set(BOB, quota(0));
    const foreign = await resume(BOB, jobId);
    expect(foreign.status).toBe(404);
    expect(world.prisma.highlightJob.rows[0]!['status']).toBe('PAUSED_CREDITS');
  });
});

describe('the monthly money limit (REQ-QUOTA-001)', () => {
  const reached = quota(10, { providerCostReached: true });
  const code = 'HIGHLIGHT_PLAN_USAGE_LIMIT_REACHED';

  const estimate = () =>
    world.call('POST', '/highlights/estimates', {
      user: ALICE,
      body: { probeToken: `probe-of-${ALICE}`, settings: SETTINGS, models: MODELS },
    });

  /** The real start gate over auth's answer, the one thing faked. */
  const authAnswers = (answer: PaygMayStartResult) => {
    const gate = new HighlightStartGateManager({
      mayStart: () => Promise.resolve(answer),
    } as unknown as PaygMeter);
    world.startGate.assertMayStart.mockImplementation((userId: string) =>
      gate.assertMayStart(userId),
    );
  };

  it('refuses the start at the limit with the plan limit error, nothing created', async () => {
    world.quotas.set(ALICE, reached);
    authAnswers({
      allowed: false,
      reason: 'LIMIT_REACHED',
      code: BillingErrorCode.PROVIDER_COST_BUDGET_EXCEEDED,
    });

    const shown = await estimate();
    const refused = await create(ALICE, 'key-money');

    expect([shown.status, shown.body['errorCode']]).toEqual([409, code]);
    expect([refused.status, refused.body['errorCode']]).toEqual([
      402,
      BillingErrorCode.PROVIDER_COST_BUDGET_EXCEEDED,
    ]);
    expect(world.prisma.highlightJob.rows).toHaveLength(0);
  });

  // Auth publishes the limit as not reached for a user whose bought credit carries on.
  it.each([
    ['below the limit', quota(10, { providerCostReached: false })],
    ['at the limit with bought credit', quota(10, { providerCostReached: false })],
    ['for an administrator', quota(10, { providerCostReached: true, adminBypass: true })],
  ])('starts %s', async (_name, figures) => {
    world.quotas.set(ALICE, figures);
    authAnswers({ allowed: true });

    expect((await estimate()).status).toBe(200);
    expect((await create(ALICE, 'key-money-ok')).status).toBe(201);
    expect(world.startGate.assertMayStart).toHaveBeenCalledTimes(1);
  });

  it('starts when auth allows it although the figures were read as reached', async () => {
    world.quotas.set(ALICE, reached);
    authAnswers({ allowed: true });

    expect((await create(ALICE, 'key-money-race')).status).toBe(201);
  });

  it.each(['TOKENS', 'CREDITS'])(
    'keeps a job paused on %s until the next month, then resumes it unchanged',
    async (reason) => {
      world.quotas.set(ALICE, quota(0));
      const created = await create(ALICE, 'key-month');
      const job = world.prisma.highlightJob.rows[0]!;
      job['status'] = 'PAUSED_CREDITS';
      job['pauseReason'] = reason;
      const charged = job['chargedMicroUsd'];
      const resume = () =>
        world.call('POST', `/highlights/jobs/${String(created.body['id'])}/resume`, {
          user: ALICE,
          body: { approvedMaxMicroUsd: 2_000_000, policyVersion: 1 },
        });

      world.quotas.set(ALICE, reached);
      const refused = await resume();
      expect([refused.status, refused.body['errorCode']]).toEqual([409, code]);
      expect(world.prisma.highlightJob.rows[0]!['status']).toBe('PAUSED_CREDITS');

      world.quotas.set(ALICE, quota(0, { providerCostReached: false }));
      expect((await resume()).status).toBe(200);
      expect(world.prisma.highlightJob.rows[0]!['chargedMicroUsd']).toBe(charged);
    },
  );
});

describe('deleting a job gives its token holds back', () => {
  it('asks the meter to release them before the job is marked for deletion', async () => {
    world.quotas.set(ALICE, quota(0));
    const created = await create(ALICE, 'key-delete');
    const jobId = String(created.body['id']);
    const removed = await world.call('DELETE', `/highlights/jobs/${jobId}`, { user: ALICE });
    expect(removed.status).toBe(202);
    expect(world.tokenMeter.releaseForJob).toHaveBeenCalledWith(jobId);
  });

  it('still deletes when the meter cannot be reached', async () => {
    world.tokenMeter.releaseForJob.mockRejectedValueOnce(new Error('auth is down'));
    const created = await create(ALICE, 'key-delete-down');
    const removed = await world.call('DELETE', `/highlights/jobs/${String(created.body['id'])}`, {
      user: ALICE,
    });
    expect(removed.status).toBe(202);
    expect(world.prisma.highlightJob.rows[0]!['status']).toBe('DELETING');
  });

  it("does not release another user's holds", async () => {
    const created = await create(ALICE, 'key-delete-foreign');
    const foreign = await world.call('DELETE', `/highlights/jobs/${String(created.body['id'])}`, {
      user: BOB,
    });
    expect(foreign.status).toBe(404);
    expect(world.tokenMeter.releaseForJob).not.toHaveBeenCalled();
  });
});
