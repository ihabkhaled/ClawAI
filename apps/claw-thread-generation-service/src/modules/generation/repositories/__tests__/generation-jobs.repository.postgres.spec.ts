import { createHash, randomUUID } from 'node:crypto';

import { Locale, ThreadPublicationType } from '@claw/shared-types';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { specDatabaseUrl } from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import { openSpecPrismaService } from '../../../../infrastructure/database/prisma/__tests__/support/spec-prisma-service.helper';
import type { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import { GenerationBudgetCloseStatus } from '../../../../common/enums/generation-budget-close-status.enum';
import type { ChatModelResponse } from '../../../models/chat-model.client';
import { BUDGET_CLOSE_MAX_ATTEMPTS } from '../../constants/generation.constants';
import type { EnqueueGenerationDto } from '../../dto/enqueue-generation.dto';
import type { EnqueueRevisionReviewDto } from '../../dto/enqueue-revision-review.dto';
import type { GenerationPipelineResult } from '../../types/generation-pipeline.types';
import { GenerationJobsRepository } from '../generation-jobs.repository';
import { repositoryDeps } from './support/repository-deps.helper';

const role = (id: string) => ({
  id,
  provider: 'p',
  model: 'm',
  maxOutputTokens: 1000,
  fallbacks: [],
});
const LONG_AGO = new Date('1990-01-01T00:00:00Z');

describe.skipIf(!specDatabaseUrl)('GenerationJobsRepository on PostgreSQL', () => {
  let prisma: PrismaService;
  let repository: GenerationJobsRepository;

  const request = (overrides: Partial<EnqueueGenerationDto> = {}): EnqueueGenerationDto => ({
    ownerId: randomUUID(),
    sourceThreadId: 'thread-1',
    idempotencyKey: randomUUID(),
    correlationId: 'corr-1',
    spendCapMicroUsd: '5000000',
    topic: 'A topic long enough to pass',
    publicationType: Object.values(ThreadPublicationType)[0] as ThreadPublicationType,
    contentLocale: Object.values(Locale)[0] as Locale,
    publicIntentVersion: '1',
    authors: [role('a1'), role('a2'), role('a3')],
    judge: role('judge'),
    critic: role('critic'),
    ...overrides,
  });

  const jobs = () => prisma.orm.public.ThreadGenerationJob;
  const read = async (id: string) => jobs().where({ id }).first();
  const set = (id: string, data: Parameters<ReturnType<typeof jobs>['updateFirst']>[0]) =>
    jobs().where({ id }).updateFirst(data);

  const newJob = async (overrides: Partial<EnqueueGenerationDto> = {}) => {
    const created = await repository.createQueued(request(overrides), { s: 1 }, 'hash', 'budget');
    if (created.result !== 'SUCCESS') throw new Error(created.result);
    return created.job;
  };
  const running = async (overrides: Partial<EnqueueGenerationDto> = {}) => {
    const job = await newJob(overrides);
    const claimed = await repository.claim(job.id, `worker-${job.id}`);
    if (!claimed) throw new Error('not claimed');
    return claimed;
  };
  const slotOf = (jobId: string) =>
    prisma.orm.public.ThreadGenerationWorkerSlot.where({ jobId }).first();
  const attemptOf = (jobId: string) =>
    prisma.orm.public.ThreadGenerationAttempt.where({ jobId })
      .orderBy((attempt) => attempt.attempt.desc())
      .first();

  const reply = (model: string): ChatModelResponse =>
    ({ model, provider: 'p', inputTokens: 1, durationMs: 5 }) as ChatModelResponse;
  const save = (jobId: string, roleName: string, round: number, model = 'm', inputHash = 'in') =>
    repository.saveCommunication({
      jobId,
      attempt: 1,
      role: roleName,
      round,
      inputHash,
      evidenceHash: 'ev',
      response: reply(model),
      output: { text: model },
    });

  beforeAll(async () => {
    prisma = await openSpecPrismaService();
    repository = new GenerationJobsRepository(prisma, ...repositoryDeps());
  });

  afterAll(async () => {
    await prisma.onModuleDestroy();
  });

  it('creates one job per idempotency key and refuses a different request for it', async () => {
    const input = request();
    const created = await repository.createQueued(input, { s: 1 }, 'hash', 'budget');
    const repeat = await repository.createQueued(input, { s: 1 }, 'hash', 'budget');

    expect(created).toMatchObject({
      result: 'SUCCESS',
      job: { status: 'QUEUED', spendCapMicroUsd: 5_000_000n, sourceSnapshot: { s: 1 } },
    });
    expect(repeat).toMatchObject({ result: 'SUCCESS' });
    expect(await repository.findByIdempotencyKey(input)).toMatchObject({ result: 'SUCCESS' });
    const changed = { ...input, topic: 'Another topic entirely' };
    expect(await repository.createQueued(changed, {}, 'h', 'b')).toEqual({ result: 'CONFLICT' });
    expect(await repository.findByIdempotencyKey(changed)).toEqual({ result: 'CONFLICT' });
    expect(await repository.findByIdempotencyKey(request())).toBeNull();
  });

  it('allows one retry child per job and refuses a deleted account', async () => {
    const parent = await newJob();
    const first = await repository.createQueued(request(), {}, 'h', 'b', parent.id);
    const second = await repository.createQueued(request(), {}, 'h', 'b', parent.id);

    expect(first.result).toBe('SUCCESS');
    expect(second).toEqual({ result: 'RETRY_CONFLICT' });
    expect(await repository.findRetryChild(parent.id)).toMatchObject({ status: 'QUEUED' });

    const gone = request();
    await prisma.orm.public.ThreadDeletedAccount.create({
      accountHash: createHash('sha256').update(gone.ownerId).digest('hex'),
      eventId: randomUUID(),
      deletedAt: new Date(),
    });
    expect(await repository.createQueued(gone, {}, 'h', 'b')).toEqual({
      result: 'ACCOUNT_DELETED',
    });
  });

  it('queues a revision review from the parent evidence, once per key', async () => {
    const parent = await newJob();
    const review: EnqueueRevisionReviewDto = {
      ownerId: parent.ownerId,
      parentJobId: parent.id,
      idempotencyKey: randomUUID(),
      correlationId: 'corr-2',
      spendCapMicroUsd: '100',
      draft: { markdown: 'text', citations: [{ evidenceId: 'e', url: 'https://a.test/' }] },
    };
    expect(await repository.createRevisionReviewQueued(review, 'b')).toEqual({
      result: 'STORAGE_ERROR',
    });
    await set(parent.id, {
      status: 'WAITING_FOR_REVIEW',
      evidenceBundle: { items: [1] },
      evidenceBundleHash: 'ev',
      evidenceVersion: 1,
    });

    const created = await repository.createRevisionReviewQueued(review, 'b');
    expect(created).toMatchObject({
      result: 'SUCCESS',
      job: { evidenceBundle: { items: [1] }, spendCapMicroUsd: 100n, status: 'QUEUED' },
    });
    expect((await repository.createRevisionReviewQueued(review, 'b')).result).toBe('SUCCESS');
    expect((await repository.findRevisionReviewByIdempotencyKey(review))?.result).toBe('SUCCESS');
    const changed = { ...review, spendCapMicroUsd: '101' };
    expect((await repository.createRevisionReviewQueued(changed, 'b')).result).toBe('CONFLICT');
    expect((await repository.findRevisionReviewByIdempotencyKey(changed))?.result).toBe('CONFLICT');
    const stranger = { ...review, ownerId: randomUUID(), idempotencyKey: randomUUID() };
    expect((await repository.createRevisionReviewQueued(stranger, 'b')).result).toBe(
      'STORAGE_ERROR',
    );
  });

  it('reads a job only for its owner and deletes a closed chain or nothing', async () => {
    const [first, second] = [await newJob(), await newJob()];
    const { id, ownerId } = first;
    await prisma.orm.public.ThreadRevisionDraft.createAndCount(
      [1, 2].map((revision) => ({
        jobId: id,
        revision,
        round: 1,
        content: { revision },
        contentHash: 'h',
      })),
    );

    expect((await repository.findOwnerState(id, ownerId))?.revisions).toEqual([
      { content: { revision: 2 } },
    ]);
    expect(await repository.findOwnerState(id, randomUUID())).toBeNull();
    expect(await repository.findProgressJob(id, ownerId)).not.toBeNull();
    expect(await repository.findRetrySource(id, randomUUID())).toBeNull();
    expect(await repository.findDeletable(id, ownerId)).not.toBeNull();
    expect((await repository.findQueued(id))?.id).toBe(id);

    await set(id, { ownerId: second.ownerId, status: 'FAILED', budgetClosedAt: new Date() });
    const chain = [id, second.id];
    expect(await repository.deleteTerminalChain(chain, second.ownerId)).toBe(false);
    expect(await read(id)).not.toBeNull();
    await set(second.id, { status: 'CANCELLED', budgetClosedAt: new Date() });
    expect(await repository.deleteTerminalChain(chain, second.ownerId)).toBe(true);
    expect(await read(id)).toBeNull();
  });

  it('counts the runnable jobs queued before this one', async () => {
    const [older, newer] = [await newJob(), await newJob()];
    await set(older.id, { createdAt: new Date('1980-01-01T00:00:00Z') });
    await set(newer.id, { createdAt: new Date('1981-01-01T00:00:00Z') });

    expect(
      await repository.countQueuedAhead({
        id: newer.id,
        createdAt: new Date('1981-01-01T00:00:00Z'),
      }),
    ).toBe(1);
  });

  it('leases a dispatch once and offers each owner oldest job first', async () => {
    const ownerId = randomUUID();
    const [first, second] = [await newJob({ ownerId }), await newJob({ ownerId })];
    await set(first.id, { nextAttemptAt: LONG_AGO });
    const offered = async () =>
      (await repository.findDispatchable(1000))
        .map((row) => row.id)
        .filter((id) => id === first.id || id === second.id);

    expect(await offered()).toEqual([first.id, second.id]);
    expect(await repository.leaseDispatch(first.id)).toBe(true);
    expect(await repository.leaseDispatch(first.id)).toBe(false);
    expect(await offered()).toEqual([second.id]);
    await repository.clearDispatchLease(first.id);
    expect(await offered()).toEqual([first.id, second.id]);
  });

  it('claims into a worker slot, heartbeats and saves the result', async () => {
    const job = await running();
    const workerId = `worker-${job.id}`;

    expect(job).toMatchObject({ status: 'RUNNING', attemptCount: 1, stage: 'SNAPSHOT' });
    expect((await read(job.id))?.stage).toBe('RESEARCH');
    expect(await repository.claim(job.id, 'other')).toBeNull();
    expect((await slotOf(job.id))?.workerId).toBe(workerId);
    expect(await repository.heartbeat(job.id, workerId, 1)).toBe(true);
    expect(await repository.heartbeat(job.id, 'other', 1)).toBe(false);

    const evidence = { researchRunId: 'r', bundle: { n: 1 }, sha256: 'ev', version: 1 as const };
    expect(await repository.saveResearchEvidence(job.id, 2, evidence)).toBe(false);
    expect(await repository.saveResearchEvidence(job.id, 1, evidence)).toBe(true);
    expect(await repository.saveMergedEvidence(job.id, 1, { bundle: { n: 2 }, sha256: 'e2' })).toBe(
      true,
    );
    await repository.saveProgress(job.id, 1, 'JUDGE', 2);
    expect(await read(job.id)).toMatchObject({ stage: 'JUDGE', round: 2 });

    const result = {
      markdown: '# m',
      citations: [],
      draftHash: 'dh',
      evidenceBundle: { n: 3 },
      evidenceHash: 'e3',
      rounds: 2,
      gapsDisclosed: true,
    } as unknown as GenerationPipelineResult;
    expect(await repository.saveResult(job.id, 1, result)).toBe(true);
    expect(await repository.saveResult(job.id, 1, result)).toBe(false);
    await repository.completeAttempt(job.id, 1);
    expect(await read(job.id)).toMatchObject({
      status: 'WAITING_FOR_REVIEW',
      evidenceBundle: { n: 3 },
      leaseOwner: null,
    });
    expect(await slotOf(job.id)).toBeNull();
    expect((await attemptOf(job.id))?.outcome).toBe('WAITING_FOR_REVIEW');
  });

  it('retries, cancels or fails a running job and frees its slot', async () => {
    const retried = await running();
    expect(await repository.retryOrFail(retried.id, 1)).toBe('RETRY');
    expect(await read(retried.id)).toMatchObject({ status: 'QUEUED', leaseOwner: null });
    expect(await slotOf(retried.id)).toBeNull();

    const cancelled = await running();
    expect(await repository.requestCancellation(cancelled.id)).toMatchObject({ queued: false });
    expect(await repository.isCancellationRequested(cancelled.id)).toBe(true);
    expect(await repository.retryOrFail(cancelled.id, 1)).toBe('CANCELLED');
    expect((await attemptOf(cancelled.id))?.outcome).toBe('CANCELLED');

    const failed = await running();
    expect(await repository.retryOrFail(failed.id, 1, 'x'.repeat(500), false)).toBe('FAILED');
    expect((await read(failed.id))?.failureSummary).toHaveLength(400);
    expect(await repository.retryOrFail(failed.id, 1)).toBe('MISSING');

    const broken = await running();
    await repository.fail(broken.id, 1);
    expect((await read(broken.id))?.status).toBe('FAILED');
    expect((await attemptOf(broken.id))?.safeErrorCode).toBe('GENERATION_FAILED');

    const waiting = await newJob();
    expect(await repository.requestCancellation(waiting.id)).toEqual({
      status: 'CANCELLED',
      queued: true,
      budgetId: 'budget',
    });
    expect(await repository.requestCancellation(randomUUID())).toBeNull();
    expect(await repository.isCancellationRequested(randomUUID())).toBe(false);
  });

  it('recovers abandoned leases by their state', async () => {
    const [retry, cancel, spent, alive] = [
      await running(),
      await running(),
      await running(),
      await running(),
    ];
    await set(retry.id, { leaseExpiresAt: LONG_AGO });
    await set(cancel.id, { leaseExpiresAt: LONG_AGO, cancelRequestedAt: new Date() });
    await set(spent.id, { leaseExpiresAt: null, attemptCount: 3, updatedAt: LONG_AGO });

    const outcomes = new Map(
      (await repository.recoverExpiredLeases()).map((row) => [row.jobId, row.outcome]),
    );

    expect(outcomes.get(retry.id)).toBe('RETRY');
    expect(outcomes.get(cancel.id)).toBe('CANCELLED');
    expect(outcomes.get(spent.id)).toBe('FAILED');
    expect(outcomes.has(alive.id)).toBe(false);
    expect((await attemptOf(retry.id))?.outcome).toBe('WORKER_LOST');
    expect(await slotOf(retry.id)).toBeNull();
    await repository.fail(alive.id, 1);
  });

  it('expires only jobs queued too long', async () => {
    const [old, fresh] = [await newJob(), await newJob()];
    await set(old.id, { nextAttemptAt: LONG_AGO });

    const expired = (await repository.expireStaleQueuedJobs()).map((row) => row.jobId);

    expect(expired).toContain(old.id);
    expect(expired).not.toContain(fresh.id);
    expect(await read(old.id)).toMatchObject({ status: 'FAILED', failureSummary: 'QUEUE_EXPIRED' });
  });

  it('closes budgets with back-off and reports each failure once', async () => {
    const job = await newJob();
    await set(job.id, { status: 'FAILED', updatedAt: LONG_AGO });
    const pending = async () =>
      (await repository.findPendingBudgetClosures(1000)).map((row) => row.id);
    const unreported = async () =>
      (await repository.findUnreportedFailures(1000)).map((row) => row.id);

    expect(await pending()).toContain(job.id);
    expect(await unreported()).toContain(job.id);
    await repository.markFailureReported(job.id);
    expect(await unreported()).not.toContain(job.id);

    expect(await repository.recordBudgetCloseFailure(job.id)).toEqual({
      attempts: 1,
      abandoned: false,
    });
    expect(await pending()).not.toContain(job.id);
    await set(job.id, { budgetCloseAttempts: BUDGET_CLOSE_MAX_ATTEMPTS - 1 });
    expect((await repository.recordBudgetCloseFailure(job.id))?.abandoned).toBe(true);
    expect((await read(job.id))?.budgetCloseStatus).toBe('CLOSE_ABANDONED');
    expect(await repository.recordBudgetCloseFailure(job.id)).toBeNull();

    const closed = await newJob();
    await repository.markBudgetClosed(closed.id, GenerationBudgetCloseStatus.RELEASED);
    await repository.markBudgetClosed(closed.id, GenerationBudgetCloseStatus.FINALIZED);
    expect((await read(closed.id))?.budgetCloseStatus).toBe('RELEASED');
  });

  it('reads the last failure code and the newest review verdicts', async () => {
    const job = await newJob();
    await prisma.orm.public.ThreadGenerationStep.createAndCount(
      [
        { seq: 1, outcome: 'FAILED', roleKind: 'JUDGE', code: 'A' },
        { seq: 2, outcome: 'RETRY', roleKind: 'JUDGE', code: null },
        { seq: 3, outcome: 'RETRY', roleKind: 'AUTHOR', code: null },
        { seq: 4, outcome: 'RETRY', roleKind: 'CRITIC', code: null },
        { seq: 5, outcome: 'FAILED', roleKind: 'JUDGE', code: null },
      ].map((step) => ({ ...step, jobId: job.id, stage: 'JUDGE' })),
    );

    expect(await repository.findLastFailureCode(job.id)).toBe('A');
    expect((await repository.findReviewVerdictSteps(job.id)).map((step) => step.seq)).toEqual([
      4, 2,
    ]);
    expect(await repository.findLastFailureCode(randomUUID())).toBeNull();
  });

  it('adds spend exactly and only ever raises it on sync', async () => {
    const job = await newJob();
    await repository.addSpend(job.id, 10);
    await repository.addSpend(job.id, 5);
    await repository.addSpend(job.id, -1);
    await repository.syncSpend(job.id, 3);
    expect(await repository.readSpentMicroUsd(job.id)).toBe(15);
    await repository.syncSpend(job.id, 100);
    await repository.syncSpend(job.id, 1.5);
    expect(await repository.readSpentMicroUsd(job.id)).toBe(100);
    expect(await repository.readSpentMicroUsd(randomUUID())).toBeNull();
  });

  it('keeps one reply per role and round and replaces it when its inputs change', async () => {
    const job = await running();
    expect(await save(job.id, 'a1', 1, 'm1')).toBe(true);
    expect(await save(job.id, 'a1', 1, 'm2')).toBe(true);
    expect(await repository.findCommunication(job.id, 'a1', 1, 'ev', 'in')).toEqual({ text: 'm1' });
    await save(job.id, 'a1', 1, 'm3', 'in2');
    expect(await repository.findCommunication(job.id, 'a1', 1, 'ev', 'in')).toBeNull();
    expect(await repository.findCommunication(job.id, 'a1', 1, 'ev', 'in2')).toEqual({
      text: 'm3',
    });
    await save(job.id, 'candidate-vote-a1', 2, 'm4');
    expect(await repository.findLastSuccessfulModel(job.id, 'a1')).toEqual({
      provider: 'p',
      model: 'm4',
    });
    expect(await repository.findLastSuccessfulModel(job.id, 'nobody')).toBeNull();

    const state = await repository.loadResumeState(job.id);
    expect(state.communications.map((row) => row.round)).toEqual([1, 2]);
    await repository.fail(job.id, 1);
    expect(await save(job.id, 'a1', 1)).toBe(false);
  });

  it('copies research and unchanged replies to a retry, once', async () => {
    const source = await running();
    await save(source.id, 'a1', 1);
    await save(source.id, 'candidate-vote-a2', 1);
    await prisma.orm.public.ThreadModelCommunication.where({
      jobId: source.id,
      role: 'a1',
    }).updateAndCount((_row, { fns }) => ({
      usage: fns.raw`'null'::jsonb`.returns('pg/jsonb@1'),
    }));
    await set(source.id, {
      evidenceBundle: { n: 1 },
      evidenceBundleHash: 'ev',
      evidenceVersion: 1,
    });
    await repository.fail(source.id, 1);
    const child = await newJob();

    expect(await repository.inheritCheckpoints(source.id, child.id, [], true)).toBe(0);
    expect(await repository.inheritCheckpoints(source.id, child.id, ['a2'])).toBe(1);
    expect(await repository.inheritCheckpoints(source.id, child.id, ['a2'])).toBe(0);
    expect(await read(child.id)).toMatchObject({ evidenceBundle: { n: 1 } });
    expect(await repository.findCommunication(child.id, 'a1', 1, 'ev', 'in')).toEqual({
      text: 'm',
    });
    expect(await repository.inheritCheckpoints(source.id, source.id, [])).toBe(0);
  });
});
