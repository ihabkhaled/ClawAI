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
import { ResearchAccessGuard } from '../../runtime-crawl/guards/research-access.guard';
import { DeepResearchAdminController } from '../controllers/deep-research-admin.controller';
import { DeepResearchController } from '../controllers/deep-research.controller';
import { DeepJobFinalizeManager } from '../managers/deep-job-finalize.manager';
import { ResearchJobRepository } from '../repositories/research-job.repository';
import { DeepResearchAdmissionService } from '../services/deep-research-admission.service';
import { DeepResearchJobsService } from '../services/deep-research-jobs.service';
import { DeepResearchSettingsService } from '../services/deep-research-settings.service';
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
  claimById: vi.fn(),
  countAttached: vi.fn(),
  setThread: vi.fn(),
};
const runs = { findById: vi.fn() };
const evidence = { persist: vi.fn() };
const finalizer = { finalize: vi.fn() };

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
    ResearchAccessGuard,
    { provide: DeepResearchAdmissionService, useValue: admission },
    { provide: DeepResearchSettingsService, useValue: settings },
    { provide: ResearchJobRepository, useValue: jobs },
    { provide: ResearchRunRepository, useValue: runs },
    { provide: ResearchEvidenceStoreService, useValue: evidence },
    { provide: DeepJobFinalizeManager, useValue: finalizer },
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

  const start = { topic: 'solar panel recycling', acknowledgeUsage: true };

  it('starts a job only for a user with research on the plan', async () => {
    admission.start.mockResolvedValue({ id: 'job-1' });
    await expect(call('POST', '/research/deep/jobs', start)).resolves.toMatchObject({
      status: 202,
    });
    expect(admission.start).toHaveBeenCalledWith('owner', start);
  });

  it('refuses a plan without research before the body is read', async () => {
    grant([Permission.RESEARCH_USE], false);
    await expect(call('POST', '/research/deep/jobs', { junk: 1 })).resolves.toMatchObject({
      status: 403,
      body: { code: 'PLAN_FEATURE_DISABLED' },
    });
    expect(admission.start).not.toHaveBeenCalled();
  });

  it('refuses a user without the research permission', async () => {
    grant([]);
    await expect(call('GET', '/research/deep/jobs')).resolves.toMatchObject({ status: 403 });
    expect(jobs.listOwned).not.toHaveBeenCalled();
  });

  it('refuses a start without the usage consent', async () => {
    await expect(
      call('POST', '/research/deep/jobs', { topic: start.topic }),
    ).resolves.toMatchObject({ status: 400 });
    expect(admission.start).not.toHaveBeenCalled();
  });

  it("answers 404 for another user's job on every job route, and changes nothing", async () => {
    jobs.findOwned.mockResolvedValue(null);
    const attempts = [
      call('GET', '/research/deep/jobs/job-1', undefined, 'intruder:USER'),
      call('POST', '/research/deep/jobs/job-1/cancel', undefined, 'intruder:USER'),
      call('POST', '/research/deep/jobs/job-1/chat', { threadId: 't1' }, 'intruder:USER'),
    ];
    for (const result of await Promise.all(attempts)) {
      expect(result.status).toBe(404);
    }
    expect(jobs.findOwned).toHaveBeenCalledWith('job-1', 'intruder');
    expect(jobs.requestCancel).not.toHaveBeenCalled();
    expect(evidence.persist).not.toHaveBeenCalled();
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

  it('lets an admin with the permission change settings, never a Free row', async () => {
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
    ).resolves.toMatchObject({ status: 400 });
    expect(settings.savePlan).not.toHaveBeenCalled();
  });
});
