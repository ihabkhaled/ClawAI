import { randomUUID } from 'node:crypto';
import { DeepResearchPauseReason } from '@claw/shared-types';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { ResearchJobStatus } from '../../../../generated/prisma';
import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import { runLedgerKey } from '../../../governance/utilities/spend-cost.utility';
import { DeepJobApprovalResult } from '../../enums/deep-job-approval-result.enum';
import { DeepJobStopReason } from '../../enums/deep-job-stop-reason.enum';
import { seedJob } from '../../__tests__/support/spec-job.factory';
import { ResearchJobPauseRepository } from '../research-job-pause.repository';
import type { DeepPlatformLimit } from '../../types/deep-job-pause.types';

describe.skipIf(!specDatabaseUrl)('ResearchJobPauseRepository on PostgreSQL', () => {
  let database: ReturnType<typeof connectSpecDatabase>;
  let repo: ResearchJobPauseRepository;
  const free: DeepPlatformLimit = { limitMicroUsd: null, monthStart: new Date('2000-01-01') };
  const noRoom: DeepPlatformLimit = { limitMicroUsd: 0, monthStart: new Date('2000-01-01') };
  const roomy: DeepPlatformLimit = {
    limitMicroUsd: Number.MAX_SAFE_INTEGER,
    monthStart: new Date('2000-01-01'),
  };
  const future = new Date('2999-01-01');

  beforeAll(() => {
    database = connectSpecDatabase();
    repo = new ResearchJobPauseRepository(database.prisma);
  });
  afterAll(async () => database.close());

  const running = (over = {}) =>
    seedJob(database.prisma, {
      status: ResearchJobStatus.RUNNING,
      leaseToken: 'lease',
      priceMicroUsd: 100n,
      maxCostMicroUsd: 100n,
      ...over,
    });
  const jobOf = async (id: string) => {
    const job = await database.prisma.orm.public.ResearchJob.where({ id }).first();
    if (job === null) {
      throw new Error('missing job');
    }
    return job;
  };
  const refOf = async (id: string) => {
    const job = await jobOf(id);
    return { jobId: id, pauseId: job.pauseId ?? '', revision: job.pauseRevision };
  };
  const stopAt = (jobId: string, addMicroUsd: number | null, platform = free) =>
    repo.stopAtLimit(
      {
        jobId,
        leaseToken: 'lease',
        pauseId: randomUUID(),
        decisionHours: 2,
        topUp: addMicroUsd === null ? null : { key: 'auto', addMicroUsd },
      },
      platform,
    );

  it('pauses at the limit, and asks for the second limit only while the platform has room', async () => {
    const [plain, auto, full] = [await running(), await running(), await running()];

    expect(await stopAt(plain.id, null)).toBe(true);
    expect(await stopAt(auto.id, 50, roomy)).toBe(true);
    expect(await stopAt(full.id, 50, noRoom)).toBe(true);
    expect(await stopAt(plain.id, null)).toBe(false);

    expect(await jobOf(plain.id)).toMatchObject({
      status: ResearchJobStatus.PAUSED_BUDGET,
      pauseReason: DeepResearchPauseReason.BUDGET_REACHED,
      pauseRevision: 1,
      leaseToken: null,
    });
    expect(await jobOf(auto.id)).toMatchObject({
      status: ResearchJobStatus.EXTENDING,
      topUpKey: 'auto',
      topUpMicroUsd: 50n,
    });
    expect((await jobOf(full.id)).status).toBe(ResearchJobStatus.PAUSED_BUDGET);
  });

  it('takes an approval once, within the platform limit, and raises the money on resume', async () => {
    const job = await running({ finalizationReserveMicroUsd: 10n });
    await database.prisma.orm.public.ResearchCostEntry.create({
      ledgerKey: runLedgerKey(job.runId),
      origin: 'RUN',
      userId: job.userId,
      heldMicroUsd: 5n,
    });
    await stopAt(job.id, null);
    const ref = await refOf(job.id);
    const topUp = { key: 'k', addMicroUsd: 40 };

    expect(await repo.approve(ref, topUp, noRoom)).toBe(DeepJobApprovalResult.NO_ROOM);
    expect(await repo.approve(ref, topUp, roomy)).toBe(DeepJobApprovalResult.ACCEPTED);
    expect(await repo.approve(ref, topUp, free)).toBe(DeepJobApprovalResult.DECIDED);
    expect((await repo.listExtending(1000)).map((row) => row.id)).toContain(job.id);

    const asked = await refOf(job.id);
    await repo.noteAsked(asked);
    const budget = { totalMicroUsd: 140, maxCostMicroUsd: 140, optionCaps: null };
    expect(await repo.resume(ref, budget)).toBe(false);
    expect(await repo.resume(asked, budget)).toBe(true);
    expect(await repo.resume({ ...asked, jobId: randomUUID() }, budget)).toBe(false);

    expect(await jobOf(job.id)).toMatchObject({
      status: ResearchJobStatus.QUEUED,
      priceMicroUsd: 140n,
      maxCostMicroUsd: 140n,
      reservedMicroUsd: 40n,
      pausedAt: null,
      pauseReason: null,
    });
    const entry = await database.prisma.orm.public.ResearchCostEntry.where({
      ledgerKey: runLedgerKey(job.runId),
    }).first();
    expect(entry?.heldMicroUsd).toBe(45n);
    await database.prisma.orm.public.ResearchJob.where({ id: job.id }).updateAndCount({
      status: ResearchJobStatus.COMPLETED,
    });
  });

  it('goes back to the owner under a new pause id when the top-up is refused', async () => {
    const job = await running();
    await stopAt(job.id, 5);

    expect(await repo.refuse(await refOf(job.id), 'second')).toBe(true);

    expect(await jobOf(job.id)).toMatchObject({
      status: ResearchJobStatus.PAUSED_BUDGET,
      pauseId: 'second',
      topUpKey: null,
      topUpMicroUsd: null,
    });
  });

  it('pauses for the owner when asked, and only as often as allowed, then resumes', async () => {
    const job = await running();

    expect(await repo.requestOwnerPause(job.id, randomUUID(), 2)).toBe(false);
    expect(await repo.requestOwnerPause(job.id, job.userId, 0)).toBe(false);
    expect(await repo.requestOwnerPause(job.id, job.userId, 2)).toBe(true);
    const stop = { jobId: job.id, leaseToken: 'lease', pauseId: 'p', maxHours: 1 };
    expect(await repo.stopForOwner(stop)).toBe(true);
    expect(await repo.stopForOwner(stop)).toBe(false);
    expect(await jobOf(job.id)).toMatchObject({
      status: ResearchJobStatus.PAUSED_OWNER,
      ownerPauses: 1,
      ownerPauseRequested: false,
    });

    const expiresBefore = (await jobOf(job.id)).expiresAt.getTime();
    expect(await repo.resumeOwner(await refOf(job.id))).toBe(true);
    const resumed = await jobOf(job.id);
    expect(resumed.status).toBe(ResearchJobStatus.QUEUED);
    expect(resumed.expiresAt.getTime()).toBeGreaterThanOrEqual(expiresBefore);
    await database.prisma.orm.public.ResearchJob.where({ id: job.id }).updateAndCount({
      status: ResearchJobStatus.COMPLETED,
    });
  });

  it('stores a new focus and drops the old plan together with the resume, once', async () => {
    const job = await running({ focus: 'old', researchPlan: { a: 1 }, ownerPauseRequested: true });
    const stop = { jobId: job.id, leaseToken: 'lease', pauseId: randomUUID(), maxHours: 1 };
    expect(await repo.stopForOwner(stop)).toBe(true);
    const ref = await refOf(job.id);
    const planState = {
      pending: [],
      inflight: [],
      used: ['asked "before"'],
      siteCursor: 0,
      dryQueries: 0,
      cachedSearches: 0,
      providersUsed: [],
      academicAsked: false,
      socialAsked: false,
    };

    expect(await repo.resumeOwner(ref, { focus: "the owner's\u0000 costs", planState })).toBe(true);
    expect(await repo.resumeOwner(ref, { focus: 'too late', planState })).toBe(false);
    expect(await jobOf(job.id)).toMatchObject({
      status: ResearchJobStatus.QUEUED,
      focus: "the owner's costs",
      researchPlan: null,
      planState,
    });
    await database.prisma.orm.public.ResearchJob.where({ id: job.id }).updateAndCount({
      status: ResearchJobStatus.COMPLETED,
    });
  });

  it('lets one caller end a paused job, and lists the overdue and cancelled ones', async () => {
    const overdue = await running();
    const waiting = await running();
    await stopAt(overdue.id, null);
    await stopAt(waiting.id, null);
    await database.prisma.orm.public.ResearchJob.where({ id: overdue.id }).updateAndCount({
      decisionDeadlineAt: new Date('2001-01-01'),
    });
    const listed = (await repo.listToEnd(1000)).map((row) => row.id);
    expect(listed).toContain(overdue.id);
    expect(listed).not.toContain(waiting.id);

    const take = { leaseToken: 'sweep', leaseUntil: future };
    const finish = { ...take, finishReason: DeepJobStopReason.TIME_CAP, overdueOnly: true };
    expect(await repo.take(await refOf(waiting.id), finish)).toBe(false);
    expect(await repo.take(await refOf(overdue.id), finish)).toBe(true);
    expect(await jobOf(overdue.id)).toMatchObject({
      status: ResearchJobStatus.RUNNING,
      finishReason: DeepJobStopReason.TIME_CAP,
      cancelRequested: false,
      leaseToken: 'sweep',
      leaseUntil: future,
    });
    expect(
      await repo.take(await refOf(waiting.id), {
        ...take,
        finishReason: null,
        overdueOnly: false,
      }),
    ).toBe(true);
    expect(await jobOf(waiting.id)).toMatchObject({ cancelRequested: true, finishReason: null });
  });
});
