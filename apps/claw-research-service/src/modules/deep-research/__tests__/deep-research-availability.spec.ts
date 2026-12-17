import { type INestApplication, Module } from '@nestjs/common';
import { APP_FILTER, Reflector } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { GlobalExceptionFilter } from '../../../app/filters/global-exception.filter';
import { ServiceTokenGuard } from '../../../app/guards/service-token.guard';
import { BusinessException } from '../../../common/errors/business.exception';
import { DeepResearchInternalController } from '../controllers/deep-research-internal.controller';
import { updateDeepSettingsSchema, upsertDeepPlanSchema } from '../dto/deep-job-admin.dto';
import { DeepJobRefusal } from '../enums/deep-job-refusal.enum';
import { DeepJobStopReason } from '../enums/deep-job-stop-reason.enum';
import { DeepResearchAvailability } from '../enums/deep-research-availability.enum';
import { DeepResearchAdmissionService } from '../services/deep-research-admission.service';
import { DeepResearchJobsService } from '../services/deep-research-jobs.service';
import { DeepResearchSettingsService } from '../services/deep-research-settings.service';
import { accessRefusalOf } from '../utilities/deep-job-admission.utility';
import { stopReasonBeforeSlice } from '../utilities/deep-job-limits.utility';
import {
  availabilityOf,
  flagsOf,
  mayUseWhileSwitch,
  workerAliveOf,
} from '../utilities/deep-research-availability.utility';
import { DEEP_JOB_DEFAULT_SETTINGS } from '../constants/deep-research.constants';
import { makeAdmission, startRequest } from './deep-admission-harness';
import { makeJob } from './deep-research-harness';

vi.mock('../../../app/config/app.config', () => ({
  AppConfig: { get: () => ({ INTER_SERVICE_AUTH_TOKEN: 't'.repeat(32) }) },
}));

const OFF = { ...DEEP_JOB_DEFAULT_SETTINGS, enabled: false, adminPreview: false };
const ADMINS = { ...DEEP_JOB_DEFAULT_SETTINGS, enabled: false, adminPreview: true };
const EVERYONE = { ...DEEP_JOB_DEFAULT_SETTINGS, enabled: true, adminPreview: false };
const FACTS = { readable: true, isAdmin: false, planSlug: 'pro', researchAllowed: true };

const failure = async (work: Promise<unknown>): Promise<BusinessException> => {
  try {
    await work;
  } catch (error) {
    if (error instanceof BusinessException) {
      return error;
    }
    throw error;
  }
  throw new Error('expected a refusal');
};

describe('the three states of the main switch', () => {
  it('reads the two stored flags as Off, Admins only or Everyone', () => {
    expect(availabilityOf(OFF)).toBe(DeepResearchAvailability.OFF);
    expect(availabilityOf(ADMINS)).toBe(DeepResearchAvailability.ADMINS);
    expect(availabilityOf(EVERYONE)).toBe(DeepResearchAvailability.EVERYONE);
    expect(availabilityOf({ enabled: true, adminPreview: true })).toBe(
      DeepResearchAvailability.EVERYONE,
    );
  });

  it('keeps `enabled` true only for Everyone, so an old reader fails closed', () => {
    expect(flagsOf(DeepResearchAvailability.OFF)).toEqual({ enabled: false, adminPreview: false });
    expect(flagsOf(DeepResearchAvailability.ADMINS)).toEqual({
      enabled: false,
      adminPreview: true,
    });
    expect(flagsOf(DeepResearchAvailability.EVERYONE)).toEqual({
      enabled: true,
      adminPreview: false,
    });
  });

  it('lets an administrator in only in Admins only, and nobody in Off', () => {
    expect(mayUseWhileSwitch(OFF, true)).toBe(false);
    expect(mayUseWhileSwitch(ADMINS, true)).toBe(true);
    expect(mayUseWhileSwitch(ADMINS, false)).toBe(false);
    expect(mayUseWhileSwitch(EVERYONE, false)).toBe(true);
  });

  it('refuses a non-admin as switched off, and an unreadable plan is never an admin', () => {
    expect(accessRefusalOf(ADMINS, FACTS)).toBe(DeepJobRefusal.SWITCHED_OFF);
    expect(accessRefusalOf(ADMINS, { ...FACTS, isAdmin: true })).toBeNull();
    expect(accessRefusalOf(ADMINS, { ...FACTS, readable: false, isAdmin: false })).toBe(
      DeepJobRefusal.SWITCHED_OFF,
    );
    expect(accessRefusalOf(OFF, { ...FACTS, isAdmin: true })).toBe(DeepJobRefusal.SWITCHED_OFF);
  });

  it('says a worker is alive only while its last beat is recent', () => {
    const now = new Date('2026-12-18T10:00:00Z');
    expect(workerAliveOf(null, now, 60_000)).toBe(false);
    expect(workerAliveOf(new Date(now.getTime() - 59_000), now, 60_000)).toBe(true);
    expect(workerAliveOf(new Date(now.getTime() - 61_000), now, 60_000)).toBe(false);
  });
});

describe('a running job when the state is lowered', () => {
  const now = Date.now();

  it('stops a non-admin job in Admins only and in Off, as a switch-off does today', () => {
    const job = makeJob({ startedByAdmin: false });
    expect(stopReasonBeforeSlice(job, ADMINS, now)).toBe(DeepJobStopReason.FEATURE_SWITCHED_OFF);
    expect(stopReasonBeforeSlice(job, OFF, now)).toBe(DeepJobStopReason.FEATURE_SWITCHED_OFF);
    expect(stopReasonBeforeSlice(job, EVERYONE, now)).toBeNull();
  });

  it('lets an admin job go on in Admins only but stops it in Off', () => {
    const job = makeJob({ startedByAdmin: true });
    expect(stopReasonBeforeSlice(job, ADMINS, now)).toBeNull();
    expect(stopReasonBeforeSlice(job, OFF, now)).toBe(DeepJobStopReason.FEATURE_SWITCHED_OFF);
  });
});

describe('starting and eligibility under Admins only (the server decides)', () => {
  let t: ReturnType<typeof makeAdmission>;

  beforeEach(() => {
    t = makeAdmission();
    t.state.settings = ADMINS;
  });

  it('refuses a non-admin who calls the start route directly, before auth-service is asked', async () => {
    const error = await failure(t.service.start(startRequest()));
    expect(error.code).toBe('DEEP_RESEARCH_SWITCHED_OFF');
    expect(t.allowance.admit).not.toHaveBeenCalled();
    expect(t.store.all()).toHaveLength(0);
  });

  it('starts an admin job and remembers it was an admin who started it', async () => {
    t.state.facts = { ...FACTS, isAdmin: true };
    const view = await t.service.start(startRequest());
    expect(view.status).toBe('QUEUED');
    expect(t.store.all()[0]).toMatchObject({ startedByAdmin: true });
  });

  it('shows a non-admin exactly the old off answer and never names the state', async () => {
    const eligibility = await t.service.eligibility('user-1');
    expect(eligibility).toMatchObject({
      available: false,
      reason: 'SWITCHED_OFF',
      caps: null,
      availability: null,
    });
  });

  it('shows an admin it is available, and tells them the state', async () => {
    t.state.facts = { ...FACTS, isAdmin: true };
    expect(await t.service.eligibility('boss')).toMatchObject({
      available: true,
      reason: null,
      availability: DeepResearchAvailability.ADMINS,
    });
  });

  it('shows an admin it is off, with the state, so the page can explain and link to the switch', async () => {
    t.state.settings = OFF;
    t.state.facts = { ...FACTS, isAdmin: true };
    expect(await t.service.eligibility('boss')).toMatchObject({
      available: false,
      reason: 'SWITCHED_OFF',
      availability: DeepResearchAvailability.OFF,
    });
  });
});

describe('chat-service starting a job on a person behalf', () => {
  let t: ReturnType<typeof makeAdmission>;
  let app: INestApplication;
  let base = '';

  @Module({
    controllers: [DeepResearchInternalController],
    providers: [
      Reflector,
      ServiceTokenGuard,
      { provide: DeepResearchAdmissionService, useFactory: () => t.service },
      { provide: DeepResearchJobsService, useValue: { cancel: vi.fn() } },
      { provide: APP_FILTER, useClass: GlobalExceptionFilter },
    ],
  })
  class ChatEntryModule {}

  beforeAll(async () => {
    t = makeAdmission();
    const moduleRef = await Test.createTestingModule({ imports: [ChatEntryModule] }).compile();
    app = moduleRef.createNestApplication();
    await app.listen(0, '127.0.0.1');
    base = await app.getUrl();
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    t.state.settings = ADMINS;
    t.state.facts = { ...FACTS };
    t.store.all().length = 0;
  });

  const startFromChat = async (): Promise<number> => {
    const response = await fetch(`${base}/internal/research/deep/jobs`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Service ${'t'.repeat(32)}` },
      body: JSON.stringify({
        userId: 'user-1',
        threadId: 'thread-1',
        userMessageId: 'msg-1',
        assistantMessageId: 'msg-2',
        topic: 'solar panel recycling',
        model: { provider: 'gemini', model: 'gemini-pro' },
        confirmedPaid: false,
      }),
    });
    return response.status;
  };

  it('is refused for a non-admin exactly as when it is off, and nothing is held', async () => {
    expect(await startFromChat()).toBe(403);
    expect(t.allowance.admit).not.toHaveBeenCalled();
    expect(t.store.all()).toHaveLength(0);
  });

  it('is accepted for an admin', async () => {
    t.state.facts = { ...FACTS, isAdmin: true };
    expect(await startFromChat()).toBe(202);
    expect(t.store.all()).toHaveLength(1);
  });
});

describe('the admin settings contract', () => {
  it('accepts the new state and still accepts the old on/off flag', () => {
    expect(updateDeepSettingsSchema.safeParse({ availability: 'ADMINS' }).success).toBe(true);
    expect(updateDeepSettingsSchema.safeParse({ enabled: true }).success).toBe(true);
    expect(updateDeepSettingsSchema.safeParse({ availability: 'SOMEONE' }).success).toBe(false);
  });

  it('accepts a plan row with or without the retired monthly count', () => {
    const bounds = { maxQueries: 10, maxPages: 5, maxMinutes: 5, maxCostMicroUsd: null };
    expect(upsertDeepPlanSchema.safeParse(bounds).success).toBe(true);
    expect(upsertDeepPlanSchema.safeParse({ ...bounds, monthlyJobs: 9 }).success).toBe(true);
    expect(upsertDeepPlanSchema.safeParse({ ...bounds, monthlyJobs: -1 }).success).toBe(false);
  });
});

describe('writing the switch and the plan rows', () => {
  const upsertConfig = vi.fn();
  const upsertPlan = vi.fn();
  const markWorkerSeen = vi.fn();
  const findConfig = vi.fn();
  const rows = {
    upsertConfig,
    upsertPlan,
    markWorkerSeen,
    findConfig,
    listPlans: vi.fn().mockResolvedValue([]),
  };
  const jobs = {
    adminUsage: vi.fn().mockResolvedValue({
      activeJobs: 0,
      queuedJobs: 0,
      jobsToday: 0,
      monthCostMicroUsd: 0,
    }),
  };
  const service = new DeepResearchSettingsService(rows as never, jobs as never);

  beforeEach(() => {
    vi.clearAllMocks();
    findConfig.mockResolvedValue(null);
    rows.listPlans.mockResolvedValue([]);
  });

  it.each([
    [{ availability: DeepResearchAvailability.ADMINS }, { enabled: false, adminPreview: true }],
    [{ availability: DeepResearchAvailability.EVERYONE }, { enabled: true, adminPreview: false }],
    [{ availability: DeepResearchAvailability.OFF }, { enabled: false, adminPreview: false }],
    [{ enabled: true }, { enabled: true, adminPreview: false }],
    [{ enabled: false }, { enabled: false, adminPreview: false }],
  ])('stores %j as %j', async (dto, flags) => {
    await service.update(dto, 'boss');
    expect(upsertConfig).toHaveBeenCalledWith(expect.objectContaining({ ...flags }));
  });

  it('lets availability win over the old flag when both are sent', async () => {
    await service.update({ enabled: true, availability: DeepResearchAvailability.ADMINS }, 'boss');
    expect(upsertConfig).toHaveBeenCalledWith(
      expect.objectContaining({ enabled: false, adminPreview: true }),
    );
  });

  it('does not touch the flags when only a number changes', async () => {
    await service.update({ maxQueriesPerJob: 50 }, 'boss');
    const written = upsertConfig.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(written).not.toHaveProperty('enabled');
    expect(written).not.toHaveProperty('adminPreview');
  });

  it('keeps the stored monthly count when a plan row is saved without it', async () => {
    await service.savePlan(
      'pro',
      { maxQueries: 10, maxPages: 5, maxMinutes: 5, maxCostMicroUsd: null },
      'boss',
    );
    expect(upsertPlan.mock.calls[0]?.[0]).not.toHaveProperty('monthlyJobs');
    await service.savePlan(
      'pro',
      { monthlyJobs: 4, maxQueries: 10, maxPages: 5, maxMinutes: 5, maxCostMicroUsd: null },
      'boss',
    );
    expect(upsertPlan.mock.calls[1]?.[0]).toMatchObject({ monthlyJobs: 4 });
  });

  it('reports the state and the worker in the admin view', async () => {
    const now = new Date('2026-12-18T10:00:00Z');
    findConfig.mockResolvedValue({
      ...DEEP_JOB_DEFAULT_SETTINGS,
      enabled: false,
      adminPreview: true,
      platformMonthlyBudgetMicroUsd: null,
      updatedAt: now,
      workerSeenAt: new Date(now.getTime() - 20_000),
    });
    const view = await service.view(now);
    expect(view.availability).toBe(DeepResearchAvailability.ADMINS);
    expect(view.worker).toEqual({ seenAt: '2026-12-18T09:59:40.000Z', alive: true });
    findConfig.mockResolvedValue(null);
    expect((await service.view(now)).worker).toEqual({ seenAt: null, alive: false });
  });

  it('stores a worker beat, and never throws when the database is down', async () => {
    await service.markWorkerSeen(new Date());
    expect(markWorkerSeen).toHaveBeenCalledOnce();
    markWorkerSeen.mockRejectedValueOnce(new Error('down'));
    await expect(service.markWorkerSeen()).resolves.toBeUndefined();
  });
});
