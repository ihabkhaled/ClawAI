import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { ResearchJobStatus } from '../../../../generated/prisma';
import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import { runLedgerKey } from '../../../governance/utilities/spend-cost.utility';
import { seedJob } from '../../__tests__/support/spec-job.factory';
import type { DeepJobCheckpoint } from '../../types/deep-research.types';
import { refundedJobWhere } from '../../utilities/deep-dashboard-query.utility';
import { ResearchJobRepository } from '../research-job.repository';

describe.skipIf(!specDatabaseUrl)('ResearchJobRepository reads and writes on PostgreSQL', () => {
  let database: ReturnType<typeof connectSpecDatabase>;
  let repo: ResearchJobRepository;
  const now = new Date('2026-12-01T00:00:00.000Z');
  const lease = new Date('2999-01-01T00:00:00.000Z');

  beforeAll(() => {
    database = connectSpecDatabase();
    repo = new ResearchJobRepository(database.prisma);
  });
  afterAll(async () => database.close());

  const seed = (over = {}) => seedJob(database.prisma, over);
  const jobOf = (id: string) => database.prisma.orm.public.ResearchJob.where({ id }).first();
  const end = (...ids: string[]) =>
    database.prisma.orm.public.ResearchJob.where((job) => job.id.in(ids)).updateAndCount({
      status: ResearchJobStatus.COMPLETED,
    });
  const sourcesOf = (jobId: string) =>
    database.prisma.orm.public.ResearchJobSource.where({ jobId })
      .orderBy((source) => source.canonicalKey.asc())
      .all();

  it('shows an owner their readable jobs only, newest first', async () => {
    const userId = randomUUID();
    const older = await seed({ userId, createdAt: new Date('2001-01-01') });
    const newer = await seed({ userId, createdAt: new Date('2002-01-01') });
    const removed = await seed({ userId, deletedAt: now });
    const expired = await seed({ userId, reportExpiresAt: new Date('2001-01-01') });
    await seed({ userId, stage: 'ADMITTING' });

    expect((await repo.listOwned(userId, 10)).map((job) => job.id)).toEqual([newer.id, older.id]);
    expect((await repo.findOwned(older.id, userId))?.id).toBe(older.id);
    expect(await repo.findOwned(older.id, randomUUID())).toBeNull();
    expect(await repo.findOwned(removed.id, userId)).toBeNull();
    expect(await repo.findOwned(expired.id, userId)).toBeNull();
    expect(await repo.hasOwned(userId)).toBe(true);
    expect(await repo.hasOwned(randomUUID())).toBe(false);
  });

  it('writes a cancel on a job not ended and a finish only once', async () => {
    const open = await seed({ status: ResearchJobStatus.QUEUED });
    const ended = await seed();

    await repo.requestCancel(ended.id, ended.userId);
    expect((await jobOf(ended.id))?.cancelRequested).toBe(false);
    expect(await repo.requestFinish(open.id, randomUUID(), 'STOP')).toBe(false);
    expect(await repo.requestFinish(open.id, open.userId, 'STOP')).toBe(true);
    expect(await repo.requestFinish(open.id, open.userId, 'AGAIN')).toBe(false);
    await repo.requestCancel(open.id, open.userId);
    expect(await jobOf(open.id)).toMatchObject({ finishReason: 'STOP', cancelRequested: true });
    await end(open.id);
  });

  it('lets one worker claim a job by id, give it back and release on shutdown', async () => {
    const { id } = await seed({ status: ResearchJobStatus.QUEUED });

    expect((await repo.claimById(id, 'one', now, lease))?.status).toBe(ResearchJobStatus.RUNNING);
    expect(await repo.claimById(id, 'two', now, lease)).toBeNull();
    expect(await repo.release(id, 'two', now, true)).toBe(false);
    expect(await repo.release(id, 'one', lease, true)).toBe(true);
    expect(await jobOf(id)).toMatchObject({ leaseToken: null, resumeCount: 1, nextRunAt: lease });
    await repo.claimById(id, 'three', now, lease);
    expect(await repo.release(id, 'three', lease, false)).toBe(true);
    await repo.claimById(id, 'four', now, lease);
    await repo.releaseTokens(['four']);
    expect(await jobOf(id)).toMatchObject({ leaseToken: null, leaseUntil: null, resumeCount: 1 });
    await end(id);
  });

  it('adds up a checkpoint, merges hits and keeps the cost row in step', async () => {
    const job = await seed({
      status: ResearchJobStatus.RUNNING,
      leaseToken: 'lease',
      reservedMicroUsd: 100n,
      resumeCount: 3,
    });
    await database.prisma.orm.public.ResearchCostEntry.create({
      ledgerKey: runLedgerKey(job.runId),
      origin: 'RUN',
      userId: job.userId,
    });
    await database.prisma.orm.public.ResearchJobSource.where({ jobId: job.id }).deleteAndCount();
    const hit = (name: string, over = {}) => ({
      url: name,
      canonicalKey: name,
      host: 'h',
      title: name,
      snippet: 'short',
      query: 'q',
      score: 2,
      providerKind: null,
      publishedAt: null,
      ...over,
    });
    const step = (over: Partial<DeepJobCheckpoint>): DeepJobCheckpoint => ({
      jobId: job.id,
      leaseToken: 'lease',
      leaseUntil: lease,
      add: {},
      ...over,
    });

    expect(await repo.checkpoint(step({ leaseToken: 'other' }))).toBeNull();
    const first = await repo.checkpoint(
      step({
        add: { searchCalls: 2, costMicroUsd: 40 },
        progressed: true,
        consecutiveFailures: 1,
        hits: [hit('a'), hit('b', { providerRead: true, providerText: 'full te\u0000xt' })],
      }),
    );
    expect(first).toMatchObject({
      searchCalls: 2,
      costMicroUsd: 40n,
      resumeCount: 0,
      consecutiveFailures: 1,
      sourcesFound: 2,
      pagesRead: 1,
      pagesAttempted: 1,
    });
    const [a, b] = await sourcesOf(job.id);
    expect(b).toMatchObject({ fetched: true, snippet: 'full text', readRoute: 'VENDOR' });

    const second = await repo.checkpoint(
      step({
        hits: [hit('a'), hit('b', { providerRead: true, providerText: 'other' })],
        triedSourceIds: [a?.id ?? ''],
        readPages: [{ id: a?.id ?? '', title: null, snippet: 'read' } as never],
        failedPages: [{ id: b?.id ?? '', failureCode: 'BLOCKED' }],
      }),
    );
    expect(second).toMatchObject({ sourcesFound: 2, pagesRead: 1 });
    expect(await sourcesOf(job.id)).toMatchObject([
      { score: 4, fetchTried: true, fetched: true, title: 'a', snippet: 'read' },
      { score: 4, failureCode: 'BLOCKED' },
    ]);
    await repo.checkpoint(step({ untriedSourceIds: [a?.id ?? ''] }));
    expect((await sourcesOf(job.id))[0]?.fetchTried).toBe(false);
    const entry = await database.prisma.orm.public.ResearchCostEntry.where({
      ledgerKey: runLedgerKey(job.runId),
    }).first();
    expect(entry).toMatchObject({ searchCalls: 2, costMicroUsd: 40n, heldMicroUsd: 60n });
    await end(job.id);
  });

  it('counts running and queued jobs and keeps them in claim order', async () => {
    const running = await repo.runningCount();
    const before = await repo.adminUsage(new Date('1940-01-01'), new Date('1940-01-01'));
    const first = await seed({
      status: ResearchJobStatus.QUEUED,
      createdAt: new Date('1941-01-01'),
      costMicroUsd: 3n,
    });
    const second = await seed({
      status: ResearchJobStatus.QUEUED,
      createdAt: new Date('1942-01-01'),
    });
    const busy = await seed({ status: ResearchJobStatus.RUNNING });

    const order = await repo.queuedOrder();
    expect(order.indexOf(first.id)).toBeLessThan(order.indexOf(second.id));
    expect(order).not.toContain(busy.id);
    expect(await repo.runningCount()).toBeGreaterThan(running - 1);
    const after = await repo.adminUsage(new Date('1940-01-01'), new Date('1940-01-01'));
    expect(after.queuedJobs).toBeGreaterThanOrEqual(2);
    expect(after.activeJobs).toBeGreaterThanOrEqual(1);
    expect(after.jobsToday).toBeGreaterThan(before.jobsToday);
    expect(after.monthCostMicroUsd).toBeGreaterThanOrEqual(3);
    await end(first.id, second.id, busy.id);
  });

  it('dates reports from their own days or the platform number, and leaves "never" alone', async () => {
    const finishedAt = new Date('1950-01-01T00:00:00.000Z');
    const exempt = { finishedAt, billing: 'EXEMPT' as const };
    const platform = await seed(exempt);
    const own = await seed({ ...exempt, reportRetentionDays: 2 });
    const never = await seed({ ...exempt, reportRetentionDays: 0 });

    expect(await repo.stampReportExpiry(10, 2)).toBe(2);

    expect((await jobOf(platform.id))?.reportExpiresAt).toEqual(new Date('1950-01-11'));
    expect((await jobOf(own.id))?.reportExpiresAt).toEqual(new Date('1950-01-03'));
    expect((await jobOf(never.id))?.reportExpiresAt).toBeNull();
  });

  it('deletes settled jobs of gone accounts with their charges, and no unsettled one', async () => {
    const gone = await seed({ removal: 'ACCOUNT', settledAt: now });
    const owed = await seed({ removal: 'ACCOUNT' });
    await database.prisma.orm.public.ResearchJobCharge.create({
      jobId: gone.id,
      operationId: 'a',
      maxMicroUsd: 1n,
    });

    expect(await repo.deleteSettledOfGoneAccounts(1000)).toBeGreaterThanOrEqual(1);

    expect(await jobOf(gone.id)).toBeNull();
    expect(await jobOf(owed.id)).not.toBeNull();
  });

  it('moves a job to a chat for its owner and counts the sources attached there', async () => {
    const job = await seed();
    const threadId = randomUUID();

    await repo.setThread(job.id, randomUUID(), 'other');
    await repo.setThread(job.id, job.userId, threadId);
    await database.prisma.orm.public.ResearchSource.create({
      runId: job.runId,
      userId: job.userId,
      threadId,
      url: 'u',
      canonicalKey: 'u',
      host: 'h',
      excerpt: 'e',
      contentHash: 'c',
      discoveredVia: 'search',
    });

    expect((await jobOf(job.id))?.threadId).toBe(threadId);
    expect(await repo.countAttached(job.runId, job.userId, threadId)).toBe(1);
    expect(await repo.countAttached(job.runId, randomUUID(), threadId)).toBe(0);
  });

  it('picks as refunded only paid jobs that delivered nothing to their owner', async () => {
    const userId = randomUUID();
    const make = (topic: string, over: object) => seed({ userId, topic, billing: 'PAID', ...over });
    const cancelled = ResearchJobStatus.CANCELLED;
    await make('failed', { status: ResearchJobStatus.FAILED });
    await make('no-report', {});
    await make('delivered', { reportMarkdown: '# r', searchesAnswered: 2 });
    await make('cancel-early', { status: cancelled });
    await make('cancel-late', { status: cancelled, queriesUsed: 1, searchCalls: 1 });
    await make('new-rule-ours', { status: cancelled, pricePolicyVersion: 2, queriesUsed: 1 });
    await make('new-rule-theirs', {
      status: cancelled,
      pricePolicyVersion: 2,
      queriesUsed: 1,
      stopReason: 'CANCELLED_BY_USER',
    });
    await make('exempt', { status: ResearchJobStatus.FAILED, billing: 'EXEMPT' });

    const rows = await database.prisma.orm.public.ResearchJob.where({ userId })
      .where(refundedJobWhere(new Date('2000-01-01')))
      .all();

    expect(rows.map((row) => row.topic).sort()).toEqual(
      ['cancel-early', 'failed', 'new-rule-ours', 'no-report'].sort(),
    );
  });
});

// Claims, sweeps and settlement lists read the whole table: these tests live in years no other spec uses.
describe.skipIf(!specDatabaseUrl)('ResearchJobRepository life cycle on PostgreSQL', () => {
  let database: ReturnType<typeof connectSpecDatabase>;
  let repo: ResearchJobRepository;
  const at = (year: number, seconds = 0): Date => new Date(Date.UTC(year, 0, 1, 0, 0, seconds));
  const caps = { maxQueries: 3, maxPages: 4, maxMinutes: 5, maxCostMicroUsd: 900 };

  beforeAll(() => {
    database = connectSpecDatabase();
    repo = new ResearchJobRepository(database.prisma);
  });
  afterAll(async () => database.close());

  const jobOf = (id: string) => database.prisma.orm.public.ResearchJob.where({ id }).first();
  const entryOf = (runId: string) =>
    database.prisma.orm.public.ResearchCostEntry.where({ ledgerKey: runLedgerKey(runId) }).first();
  const runOf = (id: string) => database.prisma.orm.public.ResearchRun.where({ id }).first();
  const open = async (
    createdAt: Date,
    userId: string = randomUUID(),
    requestKey: string = randomUUID(),
  ) => {
    const input = {
      userId,
      origin: 'PAGE',
      requestKey,
      topic: 'to\u0000pic',
      questions: ['q'],
      threadId: null,
      focus: null,
      language: null,
      reportProvider: null,
      reportModel: null,
      chatUserMessageId: null,
      chatAssistantMessageId: null,
      planSlug: 'pro',
      openTier: false,
      startedByAdmin: false,
      caps,
      reserveMicroUsd: 10,
      planState: { pending: [], inflight: [] },
      now: createdAt,
      expiresAt: at(2999),
    } as never;
    const window = { userId, dayStart: createdAt, monthStart: createdAt };
    const result = await repo.openPending(window, requestKey, () => ({ refusal: null, input }));
    if (result.job === null) {
      throw new Error('refused');
    }
    return result;
  };
  const activate = (jobId: string, now: Date) =>
    repo.activate({
      jobId,
      billing: 'PAID',
      size: 'STANDARD',
      priceMicroUsd: 500,
      caps,
      reserveMicroUsd: 200,
      planSlug: 'pro',
      openTier: false,
      pricePolicyVersion: null,
      optionCaps: [],
      finalizationReserveMicroUsd: 50,
      reportRetentionDays: 7,
      now,
      expiresAt: at(2999),
    } as never);

  it('writes a start once per key with its run and cost row, and tells the load', async () => {
    const userId = randomUUID();
    const first = await open(at(1981), userId);
    const replay = await open(at(1981), userId, first.job.requestKey ?? '');

    expect(replay).toMatchObject({ existing: true, job: { id: first.job.id } });
    expect((await repo.findByRequestKey(first.job.requestKey ?? ''))?.topic).toBe('topic');
    expect(await entryOf(first.job.runId)).toMatchObject({ userId, heldMicroUsd: 10n });
    const refused = await repo.openPending(
      { userId, dayStart: at(1981), monthStart: at(1981) },
      randomUUID(),
      (usage) => {
        expect(usage).toMatchObject({
          userActive: 1,
          userStartsToday: 1,
          userMonthSpentMicroUsd: 10,
        });
        return { refusal: 'BUSY' as never };
      },
    );
    expect(refused).toMatchObject({ refusal: 'BUSY', job: null });
    expect(
      (await repo.usage({ userId, dayStart: at(1981), monthStart: at(1981) })).userActive,
    ).toBe(1);
    expect(await repo.discardPending(first.job.id)).toBe(true);
    expect(await repo.discardPending(first.job.id)).toBe(false);
    expect(await jobOf(first.job.id)).toBeNull();
    expect(await runOf(first.job.runId)).toBeNull();
    expect(await entryOf(first.job.runId)).toBeNull();
  });

  it('activates a pending start once and claims stale ones for release', async () => {
    const stale = await open(at(1970));
    const live = await open(at(1970, 1));

    expect(await activate(live.job.id, at(1989))).toBe(true);
    expect(await activate(live.job.id, at(1989))).toBe(false);
    expect(await jobOf(live.job.id)).toMatchObject({
      stage: null,
      priceMicroUsd: 500n,
      reportRetentionDays: 7,
      finalizationReserveMicroUsd: 50n,
    });
    expect((await entryOf(live.job.runId))?.heldMicroUsd).toBe(200n);

    const claimed = await repo.claimStalePending(at(1971), 10);
    expect(claimed.map((job) => job.id)).toEqual([stale.job.id]);
    expect((await repo.claimStalePending(at(1971), 10)).map((job) => job.id)).toEqual([
      stale.job.id,
    ]);
    expect((await jobOf(stale.job.id))?.stage).toBe('RELEASING');
    await repo.discardPending(stale.job.id);
    await repo.cancelWriting(live.job.id, live.job.userId, 'X', at(1989));
    await database.prisma.orm.public.ResearchJob.where({ id: live.job.id }).updateAndCount({
      status: ResearchJobStatus.COMPLETED,
    });
  });

  it('claims the oldest due job, counts a take-over and ends it with its run and cost row', async () => {
    const older = await open(at(1980));
    const newer = await open(at(1980, 1));
    await activate(older.job.id, at(1989));
    await activate(newer.job.id, at(1989));
    const now = at(1990);

    expect(await repo.claimNext('t', now, at(1990, 60), 0)).toBeNull();
    const taken = await repo.claimNext('one', now, at(1990, 60), 100_000);
    expect(taken).toMatchObject({ id: older.job.id, resumeCount: 0, startedAt: now });
    expect((await repo.claimNext('two', now, at(1990, 60), 100_000))?.id).toBe(newer.job.id);
    expect(await repo.claimNext('three', now, at(1990, 60), 100_000)).toBeNull();

    expect(await repo.heartbeat(older.job.id, 'one', at(1990, 90))).toEqual({
      cancelRequested: false,
      finishing: false,
    });
    expect(await repo.heartbeat(older.job.id, 'two', at(1990, 90))).toBeNull();
    const retaken = await repo.claimNext('four', at(1991), at(1991, 60), 100_000);
    expect(retaken).toMatchObject({ id: older.job.id, resumeCount: 1, startedAt: now });

    const final = {
      job: retaken,
      leaseToken: 'four',
      status: ResearchJobStatus.COMPLETED,
      stopReason: 'DONE',
      bundle: { items: [] },
      errorMessage: null,
      now: at(1991, 1),
    } as never;
    expect(await repo.finalize(final)).toBe(true);
    expect(await repo.finalize(final)).toBe(false);
    expect(await runOf(older.job.runId)).toMatchObject({
      status: 'COMPLETED',
      bundle: { items: [] },
    });
    expect(await entryOf(older.job.runId)).toMatchObject({
      status: 'COMPLETED',
      heldMicroUsd: 0n,
    });

    const failed = await repo.claimNext('five', at(1992), at(1992, 60), 100_000);
    expect(
      await repo.finalize({
        job: failed,
        leaseToken: 'five',
        status: ResearchJobStatus.FAILED,
        stopReason: 'X',
        bundle: null,
        errorMessage: 'boom',
        now: at(1992, 1),
      } as never),
    ).toBe(true);
    expect(await runOf(newer.job.runId)).toMatchObject({ status: 'FAILED', errorMessage: 'boom' });
  });

  it('lists what still owes a settlement, never-tried jobs first, and settles once', async () => {
    const owed = { billing: 'EXEMPT' as const };
    const tried = await seedJob(database.prisma, { ...owed, finishedAt: at(1920) });
    const fresh = await seedJob(database.prisma, { ...owed, finishedAt: at(1921) });

    await repo.noteSettleTry(tried.id, at(1922));
    const ids = (await repo.unsettled(10_000))
      .map((job) => job.id)
      .filter((id) => id === tried.id || id === fresh.id);
    expect(ids).toEqual([fresh.id, tried.id]);
    expect(await repo.oldestUnsettledSince()).toEqual(at(1920));
    expect(await repo.markSettled(tried.id, at(1923))).toBe(true);
    expect(await repo.markSettled(tried.id, at(1923))).toBe(false);
    await repo.markSettled(fresh.id, at(1923));
  });

  it('saves a report with its cost, and lets an owner cancel a writing job', async () => {
    const job = await seedJob(database.prisma, { costMicroUsd: 5n });
    const writing = await seedJob(database.prisma, { status: ResearchJobStatus.WRITING });

    await repo.saveReport(job.id, { summary: 's\u0000' } as never, 3);
    expect(await jobOf(job.id)).toMatchObject({ report: { summary: 's' }, costMicroUsd: 8n });
    expect(await repo.cancelWriting(writing.id, randomUUID(), 'USER', at(1993))).toBe(false);
    expect(await repo.cancelWriting(writing.id, writing.userId, 'USER', at(1993))).toBe(true);
    expect(await jobOf(writing.id)).toMatchObject({
      status: ResearchJobStatus.CANCELLED,
      stopReason: 'USER',
      cancelRequested: true,
    });
  });

  it('empties a job on owner delete and on expiry, keeping the row and the fact of a report', async () => {
    const withReport = { reportMarkdown: '# secret', finishedAt: at(1930), title: 't' };
    const mine = await seedJob(database.prisma, withReport);
    const expired = await seedJob(database.prisma, {
      ...withReport,
      billing: 'EXEMPT',
      settledAt: at(1931),
      reportExpiresAt: at(1954),
    });
    await database.prisma.orm.public.ResearchReportRevision.create({
      jobId: mine.id,
      revision: 1,
      markdown: 'v',
    });

    expect(await repo.softDelete(mine.id, randomUUID(), new Date())).toBe(false);
    expect(await repo.softDelete(mine.id, mine.userId, new Date())).toBe(true);
    expect(await repo.softDelete(mine.id, mine.userId, new Date())).toBe(false);
    expect(await repo.emptyExpired(at(1919), at(1955), 10)).toBe(1);
    expect(await repo.emptyExpired(at(1919), at(1955), 10)).toBe(0);

    for (const [job, removal] of [
      [mine, 'OWNER'],
      [expired, 'RETENTION'],
    ] as const) {
      const row = await jobOf(job.id);
      expect(row).toMatchObject({ topic: '', questions: [], title: null, removal });
      expect(row?.reportMarkdown).not.toBe('# secret');
      expect(row?.reportMarkdown).not.toBeNull();
      expect(await runOf(job.runId)).toMatchObject({ intent: '', bundle: {} });
      expect(
        await database.prisma.orm.public.ResearchJobSource.where({ jobId: job.id }).all(),
      ).toEqual([]);
    }
    expect(
      await database.prisma.orm.public.ResearchReportRevision.where({ jobId: mine.id }).all(),
    ).toEqual([]);
  });

  it('lists a report close to its delete date until its owner was told, the nearest first', async () => {
    const report = { reportMarkdown: '# r' };
    const later = await seedJob(database.prisma, { ...report, reportExpiresAt: at(1944) });
    const sooner = await seedJob(database.prisma, {
      ...report,
      reportExpiresAt: at(1943),
      pricePolicyVersion: null,
    });
    await seedJob(database.prisma, { ...report, reportExpiresAt: at(1946) });
    await seedJob(database.prisma, { ...report, reportExpiresAt: at(1941) });
    await seedJob(database.prisma, { ...report, reportExpiresAt: at(1943), deletedAt: at(1942) });
    await seedJob(database.prisma, {
      ...report,
      reportExpiresAt: at(1943),
      pricePolicyVersion: 99,
    });
    await seedJob(database.prisma, { reportMarkdown: null, reportExpiresAt: at(1943) });
    const ids = async (take = 50) =>
      (await repo.listExpiring(at(1942), at(1945), take)).map((job) => job.id);

    expect(await ids()).toEqual([sooner.id, later.id]);
    expect(await ids(1)).toEqual([sooner.id]);
    await repo.markExpiryNotice(sooner.id, at(1942));
    await repo.markExpiryNotice(sooner.id, at(1950));
    expect(await ids()).toEqual([later.id]);
    expect((await jobOf(sooner.id))?.expiryNoticeAt).toEqual(at(1942));
  });
});
