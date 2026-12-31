import {
  type CanActivate,
  type ExecutionContext,
  type INestApplication,
  Module,
} from '@nestjs/common';
import { APP_FILTER, APP_GUARD, Reflector } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { RolesGuard } from '@claw/shared-auth';
import { ENTITLEMENTS_ADAPTER, PermissionGuard } from '@claw/shared-entitlements';
import { Permission } from '@claw/shared-types';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { GlobalExceptionFilter } from '../../../app/filters/global-exception.filter';
import { ResearchRunRepository } from '../../research/repositories/research-run.repository';
import { ResearchEvidenceStoreService } from '../../research/services/research-evidence-store.service';
import { DeepResearchAdminController } from '../controllers/deep-research-admin.controller';
import { DeepResearchController } from '../controllers/deep-research.controller';
import { DeepJobEndManager } from '../managers/deep-job-end.manager';
import { DeepJobPauseManager } from '../managers/deep-job-pause.manager';
import { DeepJobFinalizeManager } from '../managers/deep-job-finalize.manager';
import { ResearchJobListRepository } from '../repositories/research-job-list.repository';
import { ResearchJobSourceViewRepository } from '../repositories/research-job-source-view.repository';
import { ResearchJobRepository } from '../repositories/research-job.repository';
import { DeepDisclosureService } from '../services/deep-disclosure.service';
import { DeepResearchAdmissionService } from '../services/deep-research-admission.service';
import { DeepJobDecisionsService } from '../services/deep-job-decisions.service';
import { DeepResearchJobsService } from '../services/deep-research-jobs.service';
import { DeepResearchSettingsService } from '../services/deep-research-settings.service';
import { toJobView } from '../utilities/deep-job-view.utility';
import { makeJob } from './deep-research-harness';

/**
 * The background research routes through a real HTTP app: permission, role and
 * plan guards, pipes and the exception filter, with the REAL jobs service over a
 * fake repository, so ownership is proven where it is enforced.
 */

const adapter = { getEntitlements: vi.fn() };
const admission = { eligibility: vi.fn(), start: vi.fn() };
const settings = { view: vi.fn(), update: vi.fn(), savePlan: vi.fn(), removePlan: vi.fn() };
const jobs = {
  findOwned: vi.fn(),
  listOwned: vi.fn(),
  requestCancel: vi.fn(),
  findById: vi.fn(async () => null),
  requestFinish: vi.fn(),
  claimById: vi.fn(),
  countAttached: vi.fn(),
  setThread: vi.fn(),
  queuedOrder: vi.fn(async () => []),
  softDelete: vi.fn(),
  cancelWriting: vi.fn(),
};
const lists = { listPage: vi.fn() };
const sourceViews = { forDetail: vi.fn() };
const runs = { findById: vi.fn() };
const evidence = { persist: vi.fn() };
const finalizer = { finalize: vi.fn() };
const ends = { ended: vi.fn() };
const pauses = {
  approve: vi.fn(),
  finish: vi.fn(),
  cancel: vi.fn(async () => false),
};
const PAUSE = { pauseId: '7f4a0f0e-5f0e-4a53-9d0c-3a1f7f0b2c11', revision: 1 };
const TOP_UP = { ...PAUSE, addMicroUsd: 400, expectedTotalMicroUsd: 1_400 };

const disclosure = {
  check: vi.fn(() => ({ findings: [] })),
  hasActiveConsent: vi.fn(async () => true),
  withdraw: vi.fn(async () => {}),
};

/** Stands in for the JWT guard: `Bearer <user id>:<role>`. */
class FakeUserGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<{
      headers: Record<string, string | undefined>;
      user?: { id: string; role: string };
    }>();
    const token = request.headers['authorization']?.slice('Bearer '.length);
    if (token !== undefined) {
      const [id = '', role = ''] = token.split(':');
      request.user = { id, role };
    }
    return true;
  }
}

@Module({
  controllers: [DeepResearchController, DeepResearchAdminController],
  providers: [
    DeepResearchJobsService,
    DeepJobDecisionsService,
    { provide: DeepJobPauseManager, useValue: pauses },
    { provide: DeepResearchAdmissionService, useValue: admission },
    { provide: DeepDisclosureService, useValue: disclosure },
    { provide: DeepResearchSettingsService, useValue: settings },
    { provide: ResearchJobRepository, useValue: jobs },
    { provide: ResearchJobListRepository, useValue: lists },
    { provide: ResearchJobSourceViewRepository, useValue: sourceViews },
    { provide: ResearchRunRepository, useValue: runs },
    { provide: ResearchEvidenceStoreService, useValue: evidence },
    { provide: DeepJobFinalizeManager, useValue: finalizer },
    { provide: DeepJobEndManager, useValue: ends },
    { provide: ENTITLEMENTS_ADAPTER, useValue: adapter },
    Reflector,
    { provide: APP_GUARD, useClass: FakeUserGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
    { provide: APP_GUARD, useClass: PermissionGuard },
    { provide: APP_FILTER, useClass: GlobalExceptionFilter },
  ],
})
class DeepTestModule {}

const grant = (permissions: Permission[], allowResearchMode = true): void => {
  adapter.getEntitlements.mockResolvedValue({
    userId: 'owner',
    isAdmin: false,
    permissions,
    plan: { slug: 'pro', featureGates: { allowResearchMode } },
  });
};

const bundle = { intent: 'topic', items: [], warnings: [] };

describe('background research routes', () => {
  let app: INestApplication;
  let base = '';

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [DeepTestModule] }).compile();
    app = moduleRef.createNestApplication();
    await app.listen(0, '127.0.0.1');
    base = await app.getUrl();
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    vi.clearAllMocks();
    grant([Permission.RESEARCH_USE]);
    sourceViews.forDetail.mockResolvedValue([]);
    lists.listPage.mockResolvedValue({ rows: [], total: 0 });
  });

  const call = async (
    method: string,
    path: string,
    body?: unknown,
    user = 'owner:USER',
  ): Promise<{ status: number; body: Record<string, unknown> }> => {
    const response = await fetch(`${base}${path}`, {
      method,
      headers: { authorization: `Bearer ${user}`, 'content-type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const text = await response.text();
    return {
      status: response.status,
      body: text === '' ? {} : (JSON.parse(text) as Record<string, unknown>),
    };
  };

  const start = {
    topic: 'solar panel recycling',
    acknowledgeUsage: true,
    model: { provider: 'gemini', model: 'gemini-pro' },
  };

  it('starts a page job without a model: the writer is chosen when the report is written', async () => {
    admission.start.mockResolvedValue({ id: 'job-1' });

    await expect(
      call('POST', '/research/deep/jobs', { topic: start.topic }),
    ).resolves.toMatchObject({ status: 202 });

    expect(admission.start).toHaveBeenCalledWith(expect.objectContaining({ model: null }));
  });

  it('starts a job only for a user with research on the plan', async () => {
    admission.start.mockResolvedValue({ id: 'job-1' });
    await expect(call('POST', '/research/deep/jobs', start)).resolves.toMatchObject({
      status: 202,
    });
    expect(admission.start).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'owner',
        topic: start.topic,
        origin: 'PAGE',
        confirmedPaid: false,
      }),
    );
  });

  it('leaves the plan decision to auth-service: a plan without the research feature still reaches admission', async () => {
    grant([Permission.RESEARCH_USE], false);
    admission.start.mockResolvedValue({ id: 'job-1' });
    await expect(call('POST', '/research/deep/jobs', start)).resolves.toMatchObject({
      status: 202,
    });
    expect(admission.start).toHaveBeenCalledOnce();
  });

  // fin-live-jobs: the owner's job view showed costMicroUsd, searchCalls and pageFetches; the plan keeps them admin-only.
  it('never shows the owner what the job cost the platform, on the list, the page and the job', async () => {
    const hidden = ['costMicroUsd', 'searchCalls', 'pageFetches'];
    const job = makeJob({
      userId: 'owner',
      costMicroUsd: 65_890n,
      searchCalls: 45,
      pageFetches: 102,
    });
    jobs.listOwned.mockResolvedValue([job]);
    lists.listPage.mockResolvedValue({ rows: [job], total: 1 });
    jobs.findOwned.mockResolvedValue(job);
    admission.start.mockResolvedValue(toJobView(job, new Date()));
    const plain = (await (
      await fetch(`${base}/research/deep/jobs`, { headers: { authorization: 'Bearer owner:USER' } })
    ).json()) as Array<Record<string, unknown>>;
    const paged = (await call('GET', '/research/deep/jobs?page=1')).body['data'] as Array<
      Record<string, unknown>
    >;
    const one = (await call('GET', `/research/deep/jobs/${job.id}`)).body;
    const started = (await call('POST', '/research/deep/jobs', start)).body;
    for (const view of [plain[0] ?? {}, paged[0] ?? {}, one, started]) {
      for (const field of hidden) expect(view).not.toHaveProperty(field);
      expect(view).toHaveProperty('status');
    }
  });

  it('scopes a client request key to the user and never trusts another field', async () => {
    admission.start.mockResolvedValue({ id: 'job-1' });
    await call('POST', '/research/deep/jobs', { ...start, requestKey: 'abcdefgh12345' });
    await call(
      'POST',
      '/research/deep/jobs',
      { ...start, requestKey: 'abcdefgh12345' },
      'other:USER',
    );
    const [first, second] = admission.start.mock.calls.map((args) => args[0].requestKey);
    expect(first).toBe('page:owner:abcdefgh12345');
    expect(second).toBe('page:other:abcdefgh12345');
    expect((await call('POST', '/research/deep/jobs', { ...start, userId: 'victim' })).status).toBe(
      400,
    );
  });

  it('refuses a malformed model, key or price before admission', async () => {
    for (const bad of [
      { model: { provider: 'x', model: 'has space' } },
      { requestKey: 'short' },
      { confirmedPriceMicroUsd: -1 },
    ]) {
      expect((await call('POST', '/research/deep/jobs', { ...start, ...bad })).status).toBe(400);
    }
    expect(admission.start).not.toHaveBeenCalled();
  });

  it('refuses a user without the research permission', async () => {
    grant([]);
    await expect(call('GET', '/research/deep/jobs')).resolves.toMatchObject({ status: 403 });
    expect(jobs.listOwned).not.toHaveBeenCalled();
  });

  it('refuses a start with a model that is not a model name', async () => {
    await expect(
      call('POST', '/research/deep/jobs', {
        topic: start.topic,
        model: { provider: 'a b', model: 'm' },
      }),
    ).resolves.toMatchObject({ status: 400 });
    expect(admission.start).not.toHaveBeenCalled();
  });

  describe('the paginated list', () => {
    it('answers the shared paginated shape, scoped to the signed-in user', async () => {
      lists.listPage.mockResolvedValue({ rows: [makeJob({ userId: 'owner' })], total: 51 });
      const result = await call(
        'GET',
        '/research/deep/jobs?page=2&limit=25&q=solar&status=COMPLETED',
      );
      expect(result.status).toBe(200);
      expect(result.body['meta']).toEqual({ total: 51, page: 2, limit: 25, totalPages: 3 });
      expect(result.body['data']).toHaveLength(1);
      expect(lists.listPage).toHaveBeenCalledWith(
        'owner',
        expect.objectContaining({ page: 2, limit: 25, q: 'solar', status: 'COMPLETED' }),
      );
    });

    it('keeps the older plain list for a call with no query string', async () => {
      jobs.listOwned.mockResolvedValue([makeJob({ userId: 'owner' })]);
      const response = await fetch(`${base}/research/deep/jobs`, {
        headers: { authorization: 'Bearer owner:USER' },
      });
      expect(Array.isArray(await response.json())).toBe(true);
      expect(lists.listPage).not.toHaveBeenCalled();
    });

    it.each([
      ['a page size outside 10, 25, 50, 100', 'limit=20'],
      ['a page size that is huge', 'limit=100000'],
      ['page zero', 'page=0'],
      ['a sort column that is not allowed', 'sort=userId'],
      ['a sort that is SQL', 'sort=createdAt;DROP TABLE research_jobs'],
      ['an unknown status', 'status=EVIL'],
      ['a user id to look at someone else', 'userId=intruder'],
      ['search text over the cap', `q=${'a'.repeat(201)}`],
      ['a date that is not a date', 'from=yesterday-ish'],
    ])('refuses %s before any query runs', async (_name, query) => {
      await expect(call('GET', `/research/deep/jobs?${query}`)).resolves.toMatchObject({
        status: 400,
      });
      expect(lists.listPage).not.toHaveBeenCalled();
    });

    it('lists with the id of whoever is signed in, whatever a filter says', async () => {
      await call('GET', '/research/deep/jobs?page=1', undefined, 'someone-else:USER');
      expect(lists.listPage).toHaveBeenCalledWith('someone-else', expect.anything());
    });
  });

  it('answers 404 for a removed job on every job route, even to its owner', async () => {
    // The repository skips a removed job (`deletedAt: null`), so the service sees nothing.
    jobs.findOwned.mockResolvedValue(null);
    for (const result of await Promise.all([
      call('GET', '/research/deep/jobs/job-1'),
      call('POST', '/research/deep/jobs/job-1/cancel'),
      call('POST', '/research/deep/jobs/job-1/chat', { threadId: 't1' }),
    ])) {
      expect(result.status).toBe(404);
    }
    expect(jobs.requestCancel).not.toHaveBeenCalled();
  });

  it("answers 404 for another user's job on every job route, and changes nothing", async () => {
    jobs.findOwned.mockResolvedValue(null);
    const attempts = [
      call('GET', '/research/deep/jobs/job-1', undefined, 'intruder:USER'),
      call('POST', '/research/deep/jobs/job-1/cancel', undefined, 'intruder:USER'),
      call('POST', '/research/deep/jobs/job-1/chat', { threadId: 't1' }, 'intruder:USER'),
      call('DELETE', '/research/deep/jobs/job-1', undefined, 'intruder:USER'),
      call('POST', '/research/deep/jobs/job-1/top-up', TOP_UP, 'intruder:USER'),
      call('POST', '/research/deep/jobs/job-1/finish', {}, 'intruder:USER'),
    ];
    for (const result of await Promise.all(attempts)) {
      expect(result.status).toBe(404);
    }
    expect(jobs.findOwned).toHaveBeenCalledWith('job-1', 'intruder');
    expect(jobs.requestCancel).not.toHaveBeenCalled();
    expect(evidence.persist).not.toHaveBeenCalled();
    expect(finalizer.finalize).not.toHaveBeenCalled();
    expect(jobs.softDelete).not.toHaveBeenCalled();
    expect(pauses.approve).not.toHaveBeenCalled();
    expect(jobs.requestFinish).not.toHaveBeenCalled();
  });

  it('takes a top-up and a finish only in their exact shape, with the permission', async () => {
    const badTopUps = [
      {},
      { ...TOP_UP, addMicroUsd: 0 },
      { ...TOP_UP, addMicroUsd: -5 },
      { ...TOP_UP, addMicroUsd: 1.5 },
      { ...TOP_UP, pauseId: 'x' },
      { ...TOP_UP, userId: 'someone' },
    ];
    for (const body of badTopUps) {
      const result = await call('POST', '/research/deep/jobs/job-1/top-up', body);
      expect(result.status, JSON.stringify(body)).toBe(400);
    }
    for (const body of [{ pauseId: PAUSE.pauseId }, { revision: 1 }, { reason: 'x' }]) {
      const result = await call('POST', '/research/deep/jobs/job-1/finish', body);
      expect(result.status, JSON.stringify(body)).toBe(400);
    }
    expect(jobs.findOwned).not.toHaveBeenCalled();
    grant([]);
    for (const [path, body] of [
      ['top-up', TOP_UP],
      ['finish', PAUSE],
    ] as const) {
      expect((await call('POST', `/research/deep/jobs/job-1/${path}`, body)).status).toBe(403);
    }
  });

  it('takes a pause and a resume only from the owner, in their exact shape, and refuses while off', async () => {
    jobs.findOwned.mockImplementation(async (id: string, userId: string) =>
      userId === 'owner' ? makeJob({ id, userId, pricePolicyVersion: 2 }) : null,
    );
    for (const action of ['pause', 'resume']) {
      const stranger = await call(
        'POST',
        `/research/deep/jobs/job-1/${action}`,
        action === 'resume' ? PAUSE : undefined,
        'intruder:USER',
      );
      expect(stranger.status).toBe(404);
    }
    // The registry switch is off by default.
    const off = await call('POST', '/research/deep/jobs/job-1/pause');
    expect(off.status).toBe(409);
    expect(off.body).toMatchObject({ code: 'DEEP_RESEARCH_PAUSE_UNAVAILABLE' });
    for (const wrong of [
      {},
      { ...PAUSE, addMicroUsd: 1 },
      { ...PAUSE, revision: -1 },
      { ...PAUSE, focus: '  ' },
      { ...PAUSE, disclosureConsent: { revision: 'a'.repeat(64), locale: 'en' } },
    ]) {
      const result = await call('POST', '/research/deep/jobs/job-1/resume', wrong);
      expect(result.status).toBe(400);
    }
    const stale = await call('POST', '/research/deep/jobs/job-1/resume', PAUSE);
    expect(stale.body).toMatchObject({ code: 'DEEP_RESEARCH_PAUSE_DECIDED' });
  });

  it('answers 409 to a top-up of a job that is not waiting for one, and asks for no money', async () => {
    jobs.findOwned.mockResolvedValue(makeJob({ userId: 'owner' }));
    const result = await call('POST', '/research/deep/jobs/job-1/top-up', TOP_UP);
    expect(result).toMatchObject({ status: 409, body: { code: 'DEEP_RESEARCH_PAUSE_DECIDED' } });
    expect(pauses.approve).not.toHaveBeenCalled();
  });

  it('never finishes a job of the first price rule early', async () => {
    jobs.findOwned.mockResolvedValue(makeJob({ userId: 'owner', queriesUsed: 4 }));
    const result = await call('POST', '/research/deep/jobs/job-1/finish');
    expect(result.status).toBe(409);
    expect(jobs.requestFinish).not.toHaveBeenCalled();
  });

  it('deletes only a finished job of its owner, and answers 409 for one that is not over', async () => {
    jobs.softDelete.mockResolvedValue(true);
    jobs.findOwned.mockResolvedValue(makeJob({ userId: 'owner', status: 'COMPLETED' }));
    await expect(call('DELETE', '/research/deep/jobs/job-1')).resolves.toMatchObject({
      status: 204,
    });
    expect(jobs.softDelete).toHaveBeenCalledWith('job-1', 'owner', expect.any(Date));
    jobs.softDelete.mockClear();
    for (const status of ['QUEUED', 'RUNNING', 'WRITING'] as const) {
      jobs.findOwned.mockResolvedValue(makeJob({ userId: 'owner', status }));
      await expect(call('DELETE', '/research/deep/jobs/job-1')).resolves.toMatchObject({
        status: 409,
        body: { code: 'DEEP_RESEARCH_STILL_ACTIVE' },
      });
    }
    expect(jobs.softDelete).not.toHaveBeenCalled();
  });

  it('ends a WRITING job cancelled by its owner and settles it', async () => {
    jobs.findOwned.mockResolvedValue(makeJob({ userId: 'owner', status: 'WRITING' }));
    jobs.cancelWriting.mockResolvedValue(true);
    await call('POST', '/research/deep/jobs/job-1/cancel');
    expect(jobs.cancelWriting).toHaveBeenCalledWith(
      'job-1',
      'owner',
      'CANCELLED_BY_USER',
      expect.any(Date),
    );
    expect(ends.ended).toHaveBeenCalledWith('job-1');
    expect(finalizer.finalize).not.toHaveBeenCalled();
  });

  it('ends a job nobody is running at once when its owner cancels it', async () => {
    const job = makeJob({ userId: 'owner' });
    jobs.findOwned.mockResolvedValue(job);
    jobs.claimById.mockResolvedValue(job);
    runs.findById.mockResolvedValue(null);

    await expect(call('POST', '/research/deep/jobs/job-1/cancel')).resolves.toMatchObject({
      status: 200,
    });
    expect(finalizer.finalize).toHaveBeenCalledWith(job, expect.any(String), 'CANCELLED_BY_USER');
  });

  it('lets the owner, and only the owner, withdraw consent of a job still researching', async () => {
    jobs.findOwned.mockResolvedValue(makeJob({ userId: 'owner' }));

    await expect(call('POST', '/research/deep/jobs/job-1/consent/withdraw')).resolves.toMatchObject(
      { status: 200 },
    );
    expect(disclosure.withdraw).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 'owner' }),
      expect.any(Date),
    );

    disclosure.withdraw.mockClear();
    jobs.findOwned.mockResolvedValue(null);
    await expect(
      call('POST', '/research/deep/jobs/job-1/consent/withdraw', undefined, 'intruder:USER'),
    ).resolves.toMatchObject({ status: 404 });
    expect(disclosure.withdraw).not.toHaveBeenCalled();
  });

  it('says it is too late once the report is being written', async () => {
    disclosure.withdraw.mockClear();
    jobs.findOwned.mockResolvedValue(makeJob({ userId: 'owner', status: 'WRITING' }));

    await expect(call('POST', '/research/deep/jobs/job-1/consent/withdraw')).resolves.toMatchObject(
      { status: 409 },
    );
    expect(disclosure.withdraw).not.toHaveBeenCalled();
  });

  it('only flags a job a worker holds', async () => {
    jobs.findOwned.mockResolvedValue(makeJob({ userId: 'owner' }));
    jobs.claimById.mockResolvedValue(null);

    await call('POST', '/research/deep/jobs/job-1/cancel');

    expect(jobs.requestCancel).toHaveBeenCalledWith('job-1', 'owner');
    expect(finalizer.finalize).not.toHaveBeenCalled();
  });

  it("puts a finished result into the owner's chat memory once", async () => {
    jobs.findOwned.mockResolvedValue(makeJob({ userId: 'owner', status: 'COMPLETED' }));
    runs.findById.mockResolvedValue({ bundle });
    jobs.countAttached.mockResolvedValueOnce(0).mockResolvedValueOnce(3);

    await call('POST', '/research/deep/jobs/job-1/chat', { threadId: 'thread-9' });
    await call('POST', '/research/deep/jobs/job-1/chat', { threadId: 'thread-9' });

    expect(runs.findById).toHaveBeenCalledWith('run-1', 'owner');
    expect(evidence.persist).toHaveBeenCalledOnce();
    expect(evidence.persist).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 'owner', threadId: 'thread-9', runId: 'run-1' }),
    );
  });

  it('refuses to attach a job with no result', async () => {
    jobs.findOwned.mockResolvedValue(makeJob({ userId: 'owner' }));
    await expect(
      call('POST', '/research/deep/jobs/job-1/chat', { threadId: 't1' }),
    ).resolves.toMatchObject({ status: 409, body: { code: 'DEEP_RESEARCH_NO_RESULT' } });
  });

  it.each([
    ['GET', '/research/deep/admin', undefined],
    ['PATCH', '/research/deep/admin', { enabled: true }],
    [
      'PUT',
      '/research/deep/admin/plans/pro',
      { monthlyJobs: 9, maxQueries: 10, maxPages: 5, maxMinutes: 5, maxCostMicroUsd: null },
    ],
    ['DELETE', '/research/deep/admin/plans/pro', undefined],
  ])('keeps %s %s admin only', async (method, path, body) => {
    grant([Permission.RESEARCH_USE, Permission.RESEARCH_PROVIDERS_MANAGE]);
    await expect(call(method, path, body)).resolves.toMatchObject({ status: 403 });
    expect(settings.view).not.toHaveBeenCalled();
    expect(settings.update).not.toHaveBeenCalled();
    expect(settings.savePlan).not.toHaveBeenCalled();
    expect(settings.removePlan).not.toHaveBeenCalled();
  });

  it('lets an admin with the permission change settings, a Free bounds row included', async () => {
    grant([Permission.RESEARCH_PROVIDERS_MANAGE]);
    settings.update.mockResolvedValue({});
    await expect(
      call('PATCH', '/research/deep/admin', { enabled: true }, 'boss:ADMIN'),
    ).resolves.toMatchObject({ status: 200 });
    await expect(
      call(
        'PUT',
        '/research/deep/admin/plans/free',
        { monthlyJobs: 9, maxQueries: 10, maxPages: 5, maxMinutes: 5, maxCostMicroUsd: null },
        'boss:ADMIN',
      ),
    ).resolves.toMatchObject({ status: 200 });
    expect(settings.savePlan).toHaveBeenCalledOnce();
  });

  it('checks a question for sensitive text for its owner only, and refuses an unknown field', async () => {
    const path = '/research/deep/disclosure-check';
    expect((await call('POST', path, { topic: 'lithium recovery' })).status).toBe(200);
    expect(disclosure.check).toHaveBeenCalledWith({
      topic: 'lithium recovery',
      questions: [],
      focus: null,
    });
    expect((await call('POST', path, { topic: 'lithium recovery', userId: 'x' })).status).toBe(400);
    grant([]);
    expect((await call('POST', path, { topic: 'lithium recovery' })).status).toBe(403);
  });
});
