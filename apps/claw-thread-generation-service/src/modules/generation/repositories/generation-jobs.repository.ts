import { and, or } from '@prisma/orm-postgres/orm-client';
import type { JsonValue } from '@prisma/orm-postgres/contract-builder';
import { isUniqueViolation, requireRow } from '@claw/shared-utilities';
import { Injectable } from '@nestjs/common';
import { CachedSettingsReader } from '@claw/shared-settings';
import type { ThreadHealingCandidate } from '@claw/shared-types';
import { createHash } from 'node:crypto';
import {
  type ThreadGenerationJobUpdateInput,
  ThreadGenerationStage,
  ThreadGenerationStatus,
} from '../../../generated/prisma';
import type { PrismaModels, PrismaSession } from '../../../generated/prisma/client';
import { z } from 'zod';

import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { ThreadGenerationMetricsService } from '../../metrics/services/thread-generation-metrics.service';
import { type EnqueueGenerationDto, enqueueGenerationSchema } from '../dto/enqueue-generation.dto';
import type { EnqueueRevisionReviewDto } from '../dto/enqueue-revision-review.dto';
import type { GenerationPipelineResult } from '../types/generation-pipeline.types';
import type { StepRow } from '../types/step-recorder.types';
import type { ChatModelResponse } from '../../models/chat-model.client';
import { isSameRequest } from '../utilities/same-request.utility';
import { effectiveOwnerMaxRunning } from '../utilities/owner-max-running.utility';
import { stableJson } from '../utilities/stable-json.utility';
import { GenerationJobStorageResult } from '../../../common/enums/generation-job-storage-result.enum';
import type {
  GenerationBudgetCloseFailureState,
  GenerationCancellationState,
  GenerationJobBudgetClosure,
  GenerationJobDeletable,
  GenerationJobDispatchable,
  GenerationJobIdempotencyResponse,
  GenerationJobOwnerState,
  GenerationJobProgressRow,
  GenerationJobRetrySource,
  GenerationJobRevisionParent,
  GenerationJobRow,
  GenerationJobStorageResponse,
  GenerationJobUnreportedFailure,
  GenerationResumeState,
  GenerationStaleJob,
} from '../types/generation-job-storage.types';
import {
  BUDGET_CLOSURE_COLUMNS,
  DELETABLE_COLUMNS,
  OWNER_STATE_COLUMNS,
  PROGRESS_JOB_COLUMNS,
  RETRY_SOURCE_COLUMNS,
  REVISION_PARENT_COLUMNS,
  UNREPORTED_FAILURE_COLUMNS,
} from '../constants/generation-job-select.constants';
import { GenerationBudgetCloseStatus } from '../../../common/enums/generation-budget-close-status.enum';
import { GenerationJobAttemptOutcome } from '../../../common/enums/generation-job-attempt-outcome.enum';
import { GenerationJobRecoveryOutcome } from '../../../common/enums/generation-job-recovery-outcome.enum';
import {
  BUDGET_CLOSE_ABANDONED_STATUS,
  BUDGET_CLOSE_MAX_ATTEMPTS,
  budgetCloseDelayMs,
  GENERATION_DISPATCH_LEASE_MS,
  GENERATION_LEASE_MS,
  GENERATION_QUEUE_MAX_AGE_MS,
  GENERATION_STALE_BATCH,
  GENERATION_STALE_GRACE_MS,
  GENERATION_WORKER_SLOT_IDS,
  generationRetryDelayMs,
  MAX_GENERATION_ATTEMPTS,
} from '../constants/generation.constants';
import {
  REVIEW_VERDICT_STEPS_MAX,
  STEP_LEASE_EXPIRED_CODE,
  STEP_QUEUE_EXPIRED_CODE,
  STEP_ROW_COLUMNS,
} from '../constants/step-recorder.constants';

@Injectable()
export class GenerationJobsRepository {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: CachedSettingsReader,
    private readonly metrics: ThreadGenerationMetricsService,
  ) {}

  async findByIdempotencyKey(
    input: EnqueueGenerationDto,
  ): Promise<GenerationJobIdempotencyResponse | null> {
    const existing = await this.prisma.orm.public.ThreadGenerationJob.where({
      idempotencyKey: input.idempotencyKey,
    })
      .select('id', 'ownerId', 'request', 'status', 'correlationId')
      .first();
    if (!existing) return null;
    return existing.ownerId === input.ownerId && isSameRequest(existing.request, input)
      ? { result: GenerationJobStorageResult.SUCCESS, job: existing }
      : { result: GenerationJobStorageResult.CONFLICT };
  }

  async createQueued(
    input: EnqueueGenerationDto,
    sourceSnapshot: Record<string, unknown>,
    hash: string,
    budgetId: string,
    retriedFromJobId?: string,
  ): Promise<GenerationJobStorageResponse> {
    if (await this.isAccountDeleted(input.ownerId)) {
      return { result: GenerationJobStorageResult.ACCOUNT_DELETED };
    }
    const existing = await this.prisma.orm.public.ThreadGenerationJob.where({
      idempotencyKey: input.idempotencyKey,
    }).first();
    if (existing) {
      return existing.ownerId !== input.ownerId || !isSameRequest(existing.request, input)
        ? { result: GenerationJobStorageResult.CONFLICT }
        : { result: GenerationJobStorageResult.SUCCESS, job: existing };
    }
    try {
      const created = await this.prisma.transaction(
        async (transaction) => {
          const deleted = await transaction.orm.public.ThreadDeletedAccount.where({
            accountHash: this.hashUserId(input.ownerId),
          })
            .select('accountHash')
            .first();
          if (deleted) return { accountDeleted: true as const };
          const job = await transaction.orm.public.ThreadGenerationJob.create({
            ownerId: input.ownerId,
            sourceThreadId: input.sourceThreadId,
            idempotencyKey: input.idempotencyKey,
            correlationId: input.correlationId,
            sourceSnapshot: sourceSnapshot as JsonValue,
            sourceSnapshotHash: hash,
            request: JSON.parse(JSON.stringify(input)) as JsonValue,
            budgetId,
            spendCapMicroUsd: BigInt(input.spendCapMicroUsd),
            publicIntentVersion: input.publicIntentVersion,
            publicIntentAt: new Date(),
            retriedFromJobId: retriedFromJobId ?? null,
          });
          return { accountDeleted: false as const, job };
        },
        { isolationLevel: 'Serializable' },
      );
      if (created.accountDeleted) return { result: GenerationJobStorageResult.ACCOUNT_DELETED };
      const { job } = created;
      return { result: GenerationJobStorageResult.SUCCESS, job };
    } catch (error: unknown) {
      if (!isUniqueViolation(error)) {
        return { result: GenerationJobStorageResult.STORAGE_ERROR };
      }
      const raced = await this.prisma.orm.public.ThreadGenerationJob.where({
        idempotencyKey: input.idempotencyKey,
      }).first();
      if (raced?.ownerId === input.ownerId && isSameRequest(raced.request, input)) {
        return { result: GenerationJobStorageResult.SUCCESS, job: raced };
      }
      // No job holds this idempotency key, so the unique hit was the retry link.
      return !raced && retriedFromJobId
        ? { result: GenerationJobStorageResult.RETRY_CONFLICT }
        : { result: GenerationJobStorageResult.CONFLICT };
    }
  }

  /** The retry already created from this job, if any. */
  async findRetryChild(retriedFromJobId: string): Promise<{ id: string; status: string } | null> {
    return this.prisma.orm.public.ThreadGenerationJob.where({ retriedFromJobId })
      .select('id', 'status')
      .first();
  }

  private async isAccountDeleted(userId: string): Promise<boolean> {
    const tombstone = await this.prisma.orm.public.ThreadDeletedAccount.where({
      accountHash: this.hashUserId(userId),
    })
      .select('accountHash')
      .first();
    return tombstone !== null;
  }

  async findRevisionReviewByIdempotencyKey(
    input: EnqueueRevisionReviewDto,
  ): Promise<GenerationJobIdempotencyResponse | null> {
    const existing = await this.prisma.orm.public.ThreadGenerationJob.where({
      idempotencyKey: input.idempotencyKey,
    })
      .select('id', 'ownerId', 'request', 'status', 'correlationId')
      .first();
    if (!existing) return null;
    const expected = { kind: 'revision-review', ...input };
    return existing.ownerId === input.ownerId &&
      stableJson(this.revisionRequestForIdempotency(existing.request)) === stableJson(expected)
      ? { result: GenerationJobStorageResult.SUCCESS, job: existing }
      : { result: GenerationJobStorageResult.CONFLICT };
  }

  async findRevisionParent(
    parentJobId: string,
    ownerId: string,
  ): Promise<GenerationJobRevisionParent | null> {
    return this.prisma.orm.public.ThreadGenerationJob.where({
      id: parentJobId,
      ownerId,
      status: ThreadGenerationStatus.WAITING_FOR_REVIEW,
    })
      .select(...REVISION_PARENT_COLUMNS)
      .first();
  }

  async createRevisionReviewQueued(
    input: EnqueueRevisionReviewDto,
    budgetId: string,
  ): Promise<GenerationJobStorageResponse> {
    if (await this.isAccountDeleted(input.ownerId)) {
      return { result: GenerationJobStorageResult.ACCOUNT_DELETED };
    }
    const parent = await this.findRevisionParent(input.parentJobId, input.ownerId);
    if (!parent?.evidenceBundleHash || parent.evidenceBundle === null) {
      return { result: GenerationJobStorageResult.STORAGE_ERROR };
    }
    const originalRequest = enqueueGenerationSchema.safeParse(parent.request);
    if (!originalRequest.success) return { result: GenerationJobStorageResult.STORAGE_ERROR };
    const request = {
      kind: 'revision-review' as const,
      ...input,
      topic: originalRequest.data.topic,
      publicationType: originalRequest.data.publicationType,
      contentLocale: originalRequest.data.contentLocale,
      authors: originalRequest.data.authors,
      judge: originalRequest.data.judge,
      critic: originalRequest.data.critic,
    };
    const existing = await this.prisma.orm.public.ThreadGenerationJob.where({
      idempotencyKey: input.idempotencyKey,
    }).first();
    if (existing) {
      return existing.ownerId !== input.ownerId ||
        stableJson(this.revisionRequestForIdempotency(existing.request)) !==
          stableJson(this.revisionRequestForIdempotency(request))
        ? { result: GenerationJobStorageResult.CONFLICT }
        : { result: GenerationJobStorageResult.SUCCESS, job: existing };
    }
    try {
      const created = await this.prisma.transaction(
        async (transaction) => {
          const deleted = await transaction.orm.public.ThreadDeletedAccount.where({
            accountHash: this.hashUserId(input.ownerId),
          })
            .select('accountHash')
            .first();
          if (deleted) return { accountDeleted: true as const };
          const job = await transaction.orm.public.ThreadGenerationJob.create({
            ownerId: input.ownerId,
            sourceThreadId: parent.sourceThreadId,
            idempotencyKey: input.idempotencyKey,
            correlationId: input.correlationId,
            sourceSnapshot: parent.sourceSnapshot as JsonValue,
            sourceSnapshotHash: parent.sourceSnapshotHash,
            evidenceBundle: parent.evidenceBundle as JsonValue,
            evidenceBundleHash: parent.evidenceBundleHash,
            evidenceVersion: parent.evidenceVersion,
            request: JSON.parse(JSON.stringify(request)) as JsonValue,
            budgetId,
            spendCapMicroUsd: BigInt(input.spendCapMicroUsd),
            publicIntentVersion: parent.publicIntentVersion,
            publicIntentAt: parent.publicIntentAt,
          });
          return { accountDeleted: false as const, job };
        },
        { isolationLevel: 'Serializable' },
      );
      if (created.accountDeleted) return { result: GenerationJobStorageResult.ACCOUNT_DELETED };
      const { job } = created;
      return { result: GenerationJobStorageResult.SUCCESS, job };
    } catch (error: unknown) {
      if (!isUniqueViolation(error)) {
        return { result: GenerationJobStorageResult.STORAGE_ERROR };
      }
      const raced = await this.prisma.orm.public.ThreadGenerationJob.where({
        idempotencyKey: input.idempotencyKey,
      }).first();
      return raced?.ownerId === input.ownerId &&
        stableJson(this.revisionRequestForIdempotency(raced.request)) ===
          stableJson(this.revisionRequestForIdempotency(request))
        ? { result: GenerationJobStorageResult.SUCCESS, job: raced }
        : { result: GenerationJobStorageResult.CONFLICT };
    }
  }

  async findQueued(id: string): Promise<GenerationJobRow | null> {
    return this.prisma.orm.public.ThreadGenerationJob.where({
      id,
      status: ThreadGenerationStatus.QUEUED,
    }).first();
  }

  async findOwnerState(id: string, ownerId: string): Promise<GenerationJobOwnerState | null> {
    return this.prisma.orm.public.ThreadGenerationJob.where({ id, ownerId })
      .select(...OWNER_STATE_COLUMNS)
      .include('revisions', (revisions) =>
        revisions
          .select('content')
          .orderBy((revision) => revision.revision.desc())
          .limit(1),
      )
      .first();
  }

  async findProgressJob(id: string, ownerId: string): Promise<GenerationJobProgressRow | null> {
    return this.prisma.orm.public.ThreadGenerationJob.where({ id, ownerId })
      .select(...PROGRESS_JOB_COLUMNS)
      .first();
  }

  /**
   * How many other jobs are queued, runnable now and older than this one: its place in line.
   * Approximate on purpose (the claim is fair per owner, not strictly first come first served).
   */
  async countQueuedAhead(job: { id: string; createdAt: Date }): Promise<number> {
    return this.prisma.orm.public.ThreadGenerationJob.where({
      status: ThreadGenerationStatus.QUEUED,
    })
      .where((queued) =>
        and(
          queued.id.neq(job.id),
          queued.createdAt.lt(job.createdAt),
          queued.nextAttemptAt.lte(new Date()),
        ),
      )
      .aggregate((agg) => ({ total: agg.count() }))
      .then(({ total }) => total);
  }

  async findRetrySource(id: string, ownerId: string): Promise<GenerationJobRetrySource | null> {
    return this.prisma.orm.public.ThreadGenerationJob.where({ id, ownerId })
      .select(...RETRY_SOURCE_COLUMNS)
      .first();
  }

  async findDeletable(id: string, ownerId: string): Promise<GenerationJobDeletable | null> {
    return this.prisma.orm.public.ThreadGenerationJob.where({ id, ownerId })
      .select(...DELETABLE_COLUMNS)
      .first();
  }

  /**
   * Deletes the job and every retry ancestor in one transaction, or none of them.
   * Cascades to attempts, checkpoints, communications, drafts and steps.
   */
  async deleteTerminalChain(ids: string[], ownerId: string): Promise<boolean> {
    const qualifying = (
      models: PrismaModels,
    ): ReturnType<PrismaModels['ThreadGenerationJob']['where']> =>
      models.ThreadGenerationJob.where({ ownerId }).where((job) =>
        and(
          job.id.in(ids),
          job.budgetClosedAt.isNotNull(),
          job.status.in([
            ThreadGenerationStatus.FAILED,
            ThreadGenerationStatus.CANCELLED,
            ThreadGenerationStatus.WAITING_FOR_REVIEW,
            ThreadGenerationStatus.COMPLETED,
          ]),
        ),
      );
    return this.prisma.transaction(
      async (tx) => {
        // All or nothing: one job that no longer qualifies leaves the whole chain in place.
        const found = await qualifying(tx.orm.public).aggregate((agg) => ({ total: agg.count() }));
        return (
          found.total === ids.length &&
          (await qualifying(tx.orm.public).deleteAndCount()) === ids.length
        );
      },
      { isolationLevel: 'Serializable' },
    );
  }

  async leaseDispatch(jobId: string): Promise<boolean> {
    const now = new Date();
    const result = await this.prisma.orm.public.ThreadGenerationJob.where({
      id: jobId,
      status: ThreadGenerationStatus.QUEUED,
    })
      .where((job) =>
        and(
          job.nextAttemptAt.lte(now),
          or(job.dispatchLeaseExpiresAt.isNull(), job.dispatchLeaseExpiresAt.lte(now)),
        ),
      )
      .updateAndCount({
        dispatchLeaseExpiresAt: new Date(now.getTime() + GENERATION_DISPATCH_LEASE_MS),
      });
    return result === 1;
  }

  async clearDispatchLease(jobId: string): Promise<void> {
    await this.prisma.orm.public.ThreadGenerationJob.where({
      id: jobId,
      status: ThreadGenerationStatus.QUEUED,
    }).updateAndCount({ dispatchLeaseExpiresAt: null });
  }

  /**
   * Queued jobs that may be published now, one per owner per round (oldest first within an owner),
   * so a user with a long backlog cannot fill the batch and starve everyone behind them. An owner
   * already at the running cap is skipped: its next job would only be deferred again.
   */
  async findDispatchable(limit: number): Promise<GenerationJobDispatchable[]> {
    // An ISO string cast to timestamp keeps the UTC clock Prisma stores, whatever the session zone.
    const nowText = new Date().toISOString();
    // Read once and bound as a parameter: the SQL never embeds the number.
    const ownerMaxRunning = effectiveOwnerMaxRunning(this.settings);
    const query = this.prisma.raw.sql`
      SELECT ranked."id" FROM (
        SELECT j."id", j."next_attempt_at", j."created_at",
          ROW_NUMBER() OVER (
            PARTITION BY j."owner_id" ORDER BY j."next_attempt_at", j."created_at", j."id"
          ) AS owner_rank
        FROM "thread_generation_jobs" j
        WHERE j."status" = 'QUEUED'
          AND j."next_attempt_at" <= CAST(${nowText} AS timestamp)
          AND (
            j."dispatch_lease_expires_at" IS NULL
            OR j."dispatch_lease_expires_at" <= CAST(${nowText} AS timestamp)
          )
          AND (
            SELECT COUNT(*) FROM "thread_generation_jobs" r
            WHERE r."owner_id" = j."owner_id" AND r."status" = 'RUNNING'
          ) < ${ownerMaxRunning}
      ) ranked
      ORDER BY ranked.owner_rank, ranked."next_attempt_at", ranked."created_at", ranked."id"
      LIMIT ${limit}
    `
      .returnsRow({ id: 'pg/text@1' })
      .build();
    return this.prisma.query(query);
  }

  /** Terminal jobs whose budget is still open and whose back-off has passed, oldest first. */
  async findPendingBudgetClosures(limit: number): Promise<GenerationJobBudgetClosure[]> {
    const now = new Date();
    return this.prisma.orm.public.ThreadGenerationJob.where({ budgetClosedAt: null })
      .where((job) =>
        and(
          job.status.in([
            ThreadGenerationStatus.WAITING_FOR_REVIEW,
            ThreadGenerationStatus.FAILED,
            ThreadGenerationStatus.CANCELLED,
          ]),
          or(job.budgetCloseNextAt.isNull(), job.budgetCloseNextAt.lte(now)),
        ),
      )
      .select(...BUDGET_CLOSURE_COLUMNS)
      .orderBy([(job) => job.updatedAt.asc(), (job) => job.id.asc()])
      .limit(limit)
      .all();
  }

  /**
   * Counts one failed budget close and schedules the next try with exponential back-off. At the
   * limit the close is given up: the job is marked closed with an abandoned status so the sweep
   * stops, the owner can delete the job, and the caller logs the single terminal line.
   */
  async recordBudgetCloseFailure(jobId: string): Promise<GenerationBudgetCloseFailureState | null> {
    const job = await this.prisma.orm.public.ThreadGenerationJob.where({
      id: jobId,
      budgetClosedAt: null,
    })
      .select('budgetCloseAttempts')
      .first();
    if (!job) return null;
    const attempts = job.budgetCloseAttempts + 1;
    const now = new Date();
    const abandoned = attempts >= BUDGET_CLOSE_MAX_ATTEMPTS;
    const updated = await this.prisma.orm.public.ThreadGenerationJob.where({
      id: jobId,
      budgetClosedAt: null,
      budgetCloseAttempts: job.budgetCloseAttempts,
    }).updateAndCount(
      abandoned
        ? {
            budgetCloseAttempts: attempts,
            budgetCloseStatus: BUDGET_CLOSE_ABANDONED_STATUS,
            budgetClosedAt: now,
            budgetCloseNextAt: null,
          }
        : {
            budgetCloseAttempts: attempts,
            budgetCloseNextAt: new Date(now.getTime() + budgetCloseDelayMs(attempts)),
          },
    );
    // Another replica counted the same failure first: it owns the log line.
    return updated === 1 ? { attempts, abandoned } : null;
  }

  /** Failed jobs not yet reported to operators, oldest first. */
  async findUnreportedFailures(limit: number): Promise<GenerationJobUnreportedFailure[]> {
    return this.prisma.orm.public.ThreadGenerationJob.where({
      status: ThreadGenerationStatus.FAILED,
      failureReportedAt: null,
    })
      .select(...UNREPORTED_FAILURE_COLUMNS)
      .include('attempts', (attempts) =>
        attempts
          .select('startedAt')
          .orderBy((attempt) => attempt.startedAt.asc())
          .limit(1),
      )
      .orderBy([(job) => job.updatedAt.asc(), (job) => job.id.asc()])
      .limit(limit)
      .all();
  }

  async markFailureReported(jobId: string): Promise<void> {
    await this.prisma.orm.public.ThreadGenerationJob.where({
      id: jobId,
      failureReportedAt: null,
    }).updateAndCount({ failureReportedAt: new Date() });
  }

  /** The newest review steps (Judge and Critic RETRY steps carry the verdict), newest first. */
  async findReviewVerdictSteps(jobId: string): Promise<StepRow[]> {
    return this.prisma.orm.public.ThreadGenerationStep.where({ jobId, outcome: 'RETRY' })
      .where((step) => step.roleKind.in(['JUDGE', 'CRITIC']))
      .select(...STEP_ROW_COLUMNS)
      .orderBy((step) => step.seq.desc())
      .limit(REVIEW_VERDICT_STEPS_MAX)
      .all();
  }

  /** The code of the job's last failed step, so a retried budget close keeps its platform verdict. */
  async findLastFailureCode(jobId: string): Promise<string | null> {
    const step = await this.prisma.orm.public.ThreadGenerationStep.where({
      jobId,
      outcome: 'FAILED',
    })
      .where((candidate) => candidate.code.isNotNull())
      .select('code')
      .orderBy((candidate) => candidate.seq.desc())
      .first();
    return step?.code ?? null;
  }

  async markBudgetClosed(jobId: string, status: GenerationBudgetCloseStatus): Promise<void> {
    await this.prisma.orm.public.ThreadGenerationJob.where({
      id: jobId,
      budgetClosedAt: null,
    }).updateAndCount({ budgetCloseStatus: status, budgetClosedAt: new Date() });
  }

  async loadResumeState(jobId: string): Promise<GenerationResumeState> {
    const { job, communications } = await this.prisma.transaction(async (tx) => ({
      job: await tx.orm.public.ThreadGenerationJob.where({ id: jobId })
        .select('evidenceBundle', 'evidenceBundleHash')
        .first(),
      communications: await tx.orm.public.ThreadModelCommunication.where({ jobId })
        .select('role', 'round', 'evidenceBundleHash', 'output')
        .orderBy([
          (communication) => communication.round.asc(),
          (communication) => communication.createdAt.asc(),
        ])
        .all(),
    }));
    return {
      evidenceBundle: job?.evidenceBundle,
      evidenceBundleHash: job?.evidenceBundleHash,
      communications,
    };
  }

  async requestCancellation(jobId: string): Promise<GenerationCancellationState | null> {
    const queued = await this.prisma.orm.public.ThreadGenerationJob.where({
      id: jobId,
      status: ThreadGenerationStatus.QUEUED,
    }).updateAndCount({
      status: ThreadGenerationStatus.CANCELLED,
      cancelRequestedAt: new Date(),
      completedAt: new Date(),
    });
    if (queued === 1) {
      const job = await this.prisma.orm.public.ThreadGenerationJob.where({ id: jobId }).first();
      return job
        ? { status: job.status, queued: true, budgetId: job.budgetId }
        : { status: ThreadGenerationStatus.CANCELLED, queued: true };
    }
    await this.prisma.orm.public.ThreadGenerationJob.where({
      id: jobId,
      status: ThreadGenerationStatus.RUNNING,
      cancelRequestedAt: null,
    }).updateAndCount({ cancelRequestedAt: new Date() });
    const job = await this.prisma.orm.public.ThreadGenerationJob.where({ id: jobId }).first();
    return job ? { status: job.status, queued: false, budgetId: job.budgetId } : null;
  }

  async isCancellationRequested(jobId: string): Promise<boolean> {
    const job = await this.prisma.orm.public.ThreadGenerationJob.where({ id: jobId })
      .select('cancelRequestedAt')
      .first();
    return job !== null && job.cancelRequestedAt !== null;
  }

  async saveResearchEvidence(
    jobId: string,
    attempt: number,
    evidence: {
      researchRunId: string;
      bundle: Record<string, unknown>;
      sha256: string;
      version: 1;
    },
  ): Promise<boolean> {
    return this.prisma.transaction(async (tx) => {
      const saved = await tx.orm.public.ThreadGenerationJob.where({
        id: jobId,
        status: ThreadGenerationStatus.RUNNING,
        attemptCount: attempt,
      }).updateAndCount({
        stage: ThreadGenerationStage.AUTHOR_DRAFTS,
        evidenceBundle: evidence.bundle as JsonValue,
        evidenceBundleHash: evidence.sha256,
        evidenceVersion: evidence.version,
      });
      if (saved !== 1) return false;
      await tx.orm.public.ThreadGenerationCheckpoint.create({
        jobId,
        stage: ThreadGenerationStage.RESEARCH,
        round: 0,
        data: { researchRunId: evidence.researchRunId, evidenceHash: evidence.sha256 },
        dataHash: evidence.sha256,
      });
      return true;
    });
  }

  /**
   * Replaces the saved research bundle with the same bundle plus the items a targeted research
   * pass added (ADR-193). Fenced on the attempt like every other write. Existing items keep their
   * ids, so the citations already written still resolve; later retries inherit the larger bundle.
   */
  async saveMergedEvidence(
    jobId: string,
    attempt: number,
    evidence: { bundle: Record<string, unknown>; sha256: string },
  ): Promise<boolean> {
    const saved = await this.prisma.orm.public.ThreadGenerationJob.where({
      id: jobId,
      status: ThreadGenerationStatus.RUNNING,
      attemptCount: attempt,
    }).updateAndCount({
      evidenceBundle: evidence.bundle as JsonValue,
      evidenceBundleHash: evidence.sha256,
    });
    return saved === 1;
  }

  /**
   * Records which stage and round the running attempt is in, so the owner can follow it.
   * Fenced on the attempt number like every other write: a superseded worker changes nothing.
   */
  async saveProgress(
    jobId: string,
    attempt: number,
    stage: ThreadGenerationStage,
    round: number,
  ): Promise<void> {
    await this.prisma.orm.public.ThreadGenerationJob.where({
      id: jobId,
      status: ThreadGenerationStatus.RUNNING,
      attemptCount: attempt,
    }).updateAndCount({ stage, round });
  }

  /**
   * Adds the settled cost of one model call (integer micro-USD) to the job. Deliberately not
   * fenced on the attempt or status: the provider was paid even when the worker lost its lease
   * or the job was cancelled mid-call, and the owner's total must say so.
   */
  async addSpend(jobId: string, microUsd: number): Promise<void> {
    if (!Number.isSafeInteger(microUsd) || microUsd <= 0) return;
    await this.prisma.orm.public.ThreadGenerationJob.where({ id: jobId }).updateAndCount(
      (job, { fns }) => ({
        spentMicroCredits: fns.add(job.spentMicroCredits, BigInt(microUsd)),
      }),
    );
  }

  /** The spend recorded for the job so far in micro-USD, or null when the row is gone. */
  async readSpentMicroUsd(jobId: string): Promise<number | null> {
    const job = await this.prisma.orm.public.ThreadGenerationJob.where({ id: jobId })
      .select('spentMicroCredits')
      .first();
    return job ? Number(job.spentMicroCredits) : null;
  }

  /**
   * Raises the job's persisted spend to the budget row's settled total. Monotonic (never lowers
   * it) and not fenced on status or attempt, for the same reason as addSpend.
   */
  async syncSpend(jobId: string, settledMicroUsd: number): Promise<void> {
    if (!Number.isSafeInteger(settledMicroUsd) || settledMicroUsd <= 0) return;
    await this.prisma.orm.public.ThreadGenerationJob.where({ id: jobId })
      .where((job) => job.spentMicroCredits.lt(BigInt(settledMicroUsd)))
      .updateAndCount({ spentMicroCredits: BigInt(settledMicroUsd) });
  }

  async saveCommunication(input: {
    jobId: string;
    attempt: number;
    role: string;
    round: number;
    inputHash: string;
    evidenceHash: string;
    response: ChatModelResponse;
    output: Record<string, unknown>;
  }): Promise<boolean> {
    const output = JSON.parse(JSON.stringify(input.output)) as JsonValue;
    const usage: JsonValue = {
      inputTokens: input.response.inputTokens ?? null,
      outputTokens: input.response.outputTokens ?? null,
      durationMs: input.response.durationMs,
    };
    const checkpoint = {
      modelKey: input.response.model,
      providerKey: input.response.provider,
      inputHash: input.inputHash,
      evidenceBundleHash: input.evidenceHash,
      output,
      outputHash: createHash('sha256').update(JSON.stringify(input.output)).digest('hex'),
      usage,
    };
    return this.prisma.transaction(async (tx) => {
      const job = await tx.orm.public.ThreadGenerationJob.where({
        id: input.jobId,
        status: ThreadGenerationStatus.RUNNING,
        attemptCount: input.attempt,
      })
        .select('id')
        .first();
      if (!job) return false;
      await tx.orm.public.ThreadModelCommunication.upsert({
        create: {
          jobId: input.jobId,
          role: input.role,
          round: input.round,
          ...checkpoint,
        },
        update: {},
        conflictOn: ['jobId', 'role', 'round'],
      });
      await tx.orm.public.ThreadModelCommunication.where({
        jobId: input.jobId,
        role: input.role,
        round: input.round,
      })
        .where((communication) =>
          or(
            communication.inputHash.neq(input.inputHash),
            communication.evidenceBundleHash.neq(input.evidenceHash),
          ),
        )
        .updateAndCount({ ...checkpoint, createdAt: new Date() });
      return true;
    });
  }

  /**
   * Gives a retry the finished work of the job it retries (ADR-181): the research evidence and
   * every saved model reply except those of the roles whose model the owner changed, so the
   * retry starts at the failed phase instead of paying for the whole run again. With
   * `refreshResearch` nothing is copied: the retry researches again. Only a child that
   * has not started and has no evidence yet is touched, and rows that already exist are kept, so
   * a repeated call changes nothing. Returns how many replies were copied.
   */
  async inheritCheckpoints(
    fromJobId: string,
    toJobId: string,
    changedRoleIds: readonly string[],
    refreshResearch = false,
  ): Promise<number> {
    return this.prisma.transaction(async (tx) => {
      const child = await tx.orm.public.ThreadGenerationJob.where({ id: toJobId })
        .select('status', 'attemptCount', 'evidenceBundleHash')
        .first();
      if (child?.status !== ThreadGenerationStatus.QUEUED || child.attemptCount > 0) {
        return 0;
      }
      // "Research more" (ADR-193): nothing is inherited. The saved research is the thing being
      // refreshed, and every saved model reply is keyed to that research, so none could be replayed.
      if (refreshResearch) return 0;
      const source = await tx.orm.public.ThreadGenerationJob.where({ id: fromJobId })
        .select('evidenceBundle', 'evidenceBundleHash', 'evidenceVersion')
        .first();
      if (!source?.evidenceBundle || !source.evidenceBundleHash) return 0;
      if (child.evidenceBundleHash === null) {
        requireRow(
          await tx.orm.public.ThreadGenerationJob.where({ id: toJobId }).updateFirst({
            evidenceBundle: source.evidenceBundle as JsonValue,
            evidenceBundleHash: source.evidenceBundleHash,
            evidenceVersion: source.evidenceVersion,
          }),
          'ThreadGenerationJob',
        );
      }
      const replies = await tx.orm.public.ThreadModelCommunication.where({
        jobId: fromJobId,
      }).all();
      const kept = replies.filter(
        ({ role }) =>
          !changedRoleIds.some((roleId) => role === roleId || role.endsWith(`-${roleId}`)),
      );
      if (kept.length === 0) return 0;
      const copied = await tx.orm.public.ThreadModelCommunication.createAndCount(
        kept.map(({ id: _id, jobId: _jobId, createdAt: _createdAt, usage, output, ...row }) => ({
          ...row,
          jobId: toJobId,
          output: output as JsonValue,
          usage: usage as JsonValue,
        })),
        { onConflict: 'skip' },
      );
      // A reply without usage holds a JSON null, not SQL NULL: the ORM writes only the latter.
      if (kept.some(({ usage }) => usage === null)) {
        await tx.orm.public.ThreadModelCommunication.where({ jobId: toJobId })
          .where((communication) => communication.usage.isNull())
          .updateAndCount((_communication, { fns }) => ({
            usage: fns.raw`'null'::jsonb`.returns('pg/jsonb@1'),
          }));
      }
      return copied;
    });
  }

  async findCommunication(
    jobId: string,
    role: string,
    round: number,
    evidenceHash: string,
    inputHash: string,
  ): Promise<JsonValue | null> {
    const communication = await this.prisma.orm.public.ThreadModelCommunication.where({
      jobId,
      role,
      round,
    })
      .select('evidenceBundleHash', 'inputHash', 'output')
      .first();
    return communication?.evidenceBundleHash === evidenceHash &&
      communication.inputHash === inputHash
      ? communication.output
      : null;
  }

  /** Read the last accepted role output, including a checkpoint inherited by a retry. */
  async findLastSuccessfulModel(
    jobId: string,
    roleId: string,
  ): Promise<ThreadHealingCandidate | null> {
    const saved = await this.prisma.orm.public.ThreadModelCommunication.where({ jobId })
      .where((communication) =>
        communication.role.in([roleId, `candidate-vote-${roleId}`, `revision-author-${roleId}`]),
      )
      .select('providerKey', 'modelKey')
      .orderBy([
        (communication) => communication.round.desc(),
        (communication) => communication.createdAt.desc(),
      ])
      .first();
    return saved ? { provider: saved.providerKey, model: saved.modelKey } : null;
  }

  /**
   * Takes a QUEUED job for this worker, or returns null and leaves it queued untouched when it
   * is not runnable, its owner already runs the most jobs the setting `thread-generation.ownerMaxRunning`
   * allows (the deferral is counted in `claw_threadgen_claim_deferred_total`), or no worker slot
   * is free. Null is never an error: the message is acked and the recovery sweep re-publishes the
   * job once its dispatch lease lapses, so a deferred job is delayed, not lost.
   */
  async claim(id: string, workerId: string): Promise<GenerationJobRow | null> {
    const now = new Date();
    return this.prisma.transaction(async (tx) => {
      const candidate = await tx.orm.public.ThreadGenerationJob.where({
        id,
        status: ThreadGenerationStatus.QUEUED,
      })
        .where((job) =>
          and(job.nextAttemptAt.lte(now), job.attemptCount.lt(MAX_GENERATION_ATTEMPTS)),
        )
        .select('ownerId')
        .first();
      if (!candidate) return null;
      // One claim per owner at a time, so two replicas cannot both pass the running-count check.
      await tx.execute(
        tx.raw.sql`SELECT pg_advisory_xact_lock(hashtext(${candidate.ownerId}))`
          .affectedCount()
          .build(),
      );
      const running = (
        await tx.orm.public.ThreadGenerationJob.where({
          ownerId: candidate.ownerId,
          status: ThreadGenerationStatus.RUNNING,
        }).aggregate((agg) => ({ total: agg.count() }))
      ).total;
      // Only a new claim waits: a job already running is never touched by a lowered cap.
      if (running >= effectiveOwnerMaxRunning(this.settings)) {
        this.metrics.recordClaimDeferred();
        return null;
      }
      const claimed = await tx.orm.public.ThreadGenerationJob.where({
        id,
        status: ThreadGenerationStatus.QUEUED,
      })
        .where((job) => job.attemptCount.lt(MAX_GENERATION_ATTEMPTS))
        .updateAndCount((job, { fns }) => ({
          status: ThreadGenerationStatus.RUNNING,
          attemptCount: fns.add(job.attemptCount, 1),
          leaseOwner: workerId,
          leaseExpiresAt: new Date(now.getTime() + GENERATION_LEASE_MS),
          dispatchLeaseExpiresAt: null,
        }));
      if (claimed !== 1) return null;
      if (!(await this.claimWorkerSlot(tx, id, workerId, now))) {
        await tx.orm.public.ThreadGenerationJob.where({
          id,
          status: ThreadGenerationStatus.RUNNING,
          leaseOwner: workerId,
        }).updateAndCount((job, { fns }) => ({
          status: ThreadGenerationStatus.QUEUED,
          attemptCount: fns.subtract(job.attemptCount, 1),
          leaseOwner: null,
          leaseExpiresAt: null,
        }));
        return null;
      }
      const job = await tx.orm.public.ThreadGenerationJob.where({ id }).first();
      if (!job) return null;
      if (job.evidenceBundle === null) {
        await tx.orm.public.ThreadGenerationJob.where({
          id,
          status: ThreadGenerationStatus.RUNNING,
          attemptCount: job.attemptCount,
        }).updateAndCount({ stage: ThreadGenerationStage.RESEARCH });
      }
      await tx.orm.public.ThreadGenerationAttempt.create({
        jobId: id,
        attempt: job.attemptCount,
        workerId,
      });
      return job;
    });
  }

  private async claimWorkerSlot(
    tx: PrismaSession,
    jobId: string,
    workerId: string,
    now: Date,
  ): Promise<boolean> {
    for (const slotId of GENERATION_WORKER_SLOT_IDS) {
      const slot = await tx.orm.public.ThreadGenerationWorkerSlot.where({ slotId })
        .where((free) => or(free.jobId.isNull(), free.leaseExpiresAt.lte(now)))
        .updateAndCount({
          jobId,
          workerId,
          leaseExpiresAt: new Date(now.getTime() + GENERATION_LEASE_MS),
          heartbeatAt: now,
        });
      if (slot === 1) return true;
    }
    return false;
  }

  async heartbeat(jobId: string, workerId: string, attempt: number): Promise<boolean> {
    const now = new Date();
    const leaseExpiresAt = new Date(now.getTime() + GENERATION_LEASE_MS);
    const updated = await this.prisma.orm.public.ThreadGenerationJob.where({
      id: jobId,
      status: ThreadGenerationStatus.RUNNING,
      leaseOwner: workerId,
      attemptCount: attempt,
    }).updateAndCount({ leaseExpiresAt });
    if (updated !== 1) return false;
    await this.prisma.transaction(async (tx) => {
      await tx.orm.public.ThreadGenerationAttempt.where({
        jobId,
        attempt,
        workerId,
        finishedAt: null,
      }).updateAndCount({ heartbeatAt: now });
      await tx.orm.public.ThreadGenerationWorkerSlot.where({ jobId, workerId }).updateAndCount({
        leaseExpiresAt,
        heartbeatAt: now,
      });
    });
    return true;
  }

  async retryOrFail(
    jobId: string,
    attempt: number,
    failureSummary: string | null = null,
    retryable = true,
  ): Promise<GenerationJobRecoveryOutcome> {
    const now = new Date();
    return this.prisma.transaction(async (tx) => {
      const job = await tx.orm.public.ThreadGenerationJob.where({
        id: jobId,
        status: ThreadGenerationStatus.RUNNING,
        attemptCount: attempt,
      })
        .select('cancelRequestedAt')
        .first();
      if (!job) return GenerationJobRecoveryOutcome.MISSING;
      const cancelled = job.cancelRequestedAt !== null;
      const retry = retryable && !cancelled && attempt < MAX_GENERATION_ATTEMPTS;
      let outcome = GenerationJobRecoveryOutcome.FAILED;
      let jobUpdate: ThreadGenerationJobUpdateInput;
      let attemptOutcome = GenerationJobAttemptOutcome.FAILED;
      let safeErrorCode: string | null = 'GENERATION_FAILED';
      if (cancelled) {
        outcome = GenerationJobRecoveryOutcome.CANCELLED;
        attemptOutcome = GenerationJobAttemptOutcome.CANCELLED;
        safeErrorCode = null;
        jobUpdate = {
          status: ThreadGenerationStatus.CANCELLED,
          completedAt: now,
          leaseOwner: null,
          leaseExpiresAt: null,
        };
      } else if (retry) {
        outcome = GenerationJobRecoveryOutcome.RETRY;
        attemptOutcome = GenerationJobAttemptOutcome.RETRY;
        safeErrorCode = 'GENERATION_ATTEMPT_RETRY';
        jobUpdate = {
          status: ThreadGenerationStatus.QUEUED,
          safeErrorCode,
          nextAttemptAt: new Date(now.getTime() + generationRetryDelayMs(attempt)),
          dispatchLeaseExpiresAt: null,
          leaseOwner: null,
          leaseExpiresAt: null,
        };
      } else {
        jobUpdate = {
          status: ThreadGenerationStatus.FAILED,
          safeErrorCode,
          failureSummary: failureSummary?.slice(0, 400) ?? null,
          completedAt: now,
          leaseOwner: null,
          leaseExpiresAt: null,
        };
      }
      await tx.orm.public.ThreadGenerationJob.where({
        id: jobId,
        status: ThreadGenerationStatus.RUNNING,
        attemptCount: attempt,
      }).updateAndCount(jobUpdate);
      await tx.orm.public.ThreadGenerationAttempt.where({
        jobId,
        attempt,
        finishedAt: null,
      }).updateAndCount({
        finishedAt: now,
        outcome: attemptOutcome,
        safeErrorCode,
      });
      await this.releaseWorkerSlot(tx, jobId);
      return outcome;
    });
  }

  async recoverExpiredLeases(): Promise<
    Array<{ jobId: string; budgetId: string; outcome: GenerationJobRecoveryOutcome }>
  > {
    const now = new Date();
    return this.prisma.transaction(async (tx) => {
      const stale = await this.abandonedLeases(tx.orm.public, now)
        .select('id', 'budgetId', 'attemptCount', 'cancelRequestedAt')
        .orderBy([(job) => job.leaseExpiresAt.asc(), (job) => job.createdAt.asc()])
        .limit(GENERATION_WORKER_SLOT_IDS.length)
        .all();
      const recovered: Array<{
        jobId: string;
        budgetId: string;
        outcome: GenerationJobRecoveryOutcome;
      }> = [];
      for (const job of stale) {
        const cancelled = job.cancelRequestedAt !== null;
        const retry = !cancelled && job.attemptCount < MAX_GENERATION_ATTEMPTS;
        let outcome = GenerationJobRecoveryOutcome.FAILED;
        let attemptOutcome = GenerationJobAttemptOutcome.FAILED;
        let attemptSafeErrorCode: string | null = 'GENERATION_FAILED';
        let jobUpdate: ThreadGenerationJobUpdateInput;
        if (cancelled) {
          outcome = GenerationJobRecoveryOutcome.CANCELLED;
          attemptOutcome = GenerationJobAttemptOutcome.CANCELLED;
          attemptSafeErrorCode = null;
          jobUpdate = {
            status: ThreadGenerationStatus.CANCELLED,
            completedAt: now,
            leaseOwner: null,
            leaseExpiresAt: null,
          };
        } else if (retry) {
          outcome = GenerationJobRecoveryOutcome.RETRY;
          attemptOutcome = GenerationJobAttemptOutcome.WORKER_LOST;
          attemptSafeErrorCode = 'GENERATION_WORKER_LOST';
          jobUpdate = {
            status: ThreadGenerationStatus.QUEUED,
            safeErrorCode: 'GENERATION_WORKER_LOST',
            nextAttemptAt: new Date(now.getTime() + generationRetryDelayMs(job.attemptCount)),
            dispatchLeaseExpiresAt: null,
            leaseOwner: null,
            leaseExpiresAt: null,
          };
        } else {
          jobUpdate = {
            status: ThreadGenerationStatus.FAILED,
            safeErrorCode: 'GENERATION_FAILED',
            failureSummary: STEP_LEASE_EXPIRED_CODE,
            completedAt: now,
            leaseOwner: null,
            leaseExpiresAt: null,
          };
        }
        const recoveredCount = await this.abandonedLeases(tx.orm.public, now)
          .where({ id: job.id })
          .updateAndCount(jobUpdate);
        if (recoveredCount !== 1) continue;
        await tx.orm.public.ThreadGenerationAttempt.where({
          jobId: job.id,
          attempt: job.attemptCount,
          finishedAt: null,
        }).updateAndCount({
          finishedAt: now,
          outcome: attemptOutcome,
          safeErrorCode: attemptSafeErrorCode,
        });
        await this.releaseWorkerSlot(tx, job.id);
        recovered.push({ jobId: job.id, budgetId: job.budgetId, outcome });
      }
      return recovered;
    });
  }

  /**
   * A RUNNING job whose lease ran out, or one with no lease at all (no owner) that nothing has
   * touched for a lease plus the grace period (no heartbeat). Both are abandoned by their worker.
   */
  private abandonedLeases(
    models: PrismaModels,
    now: Date,
  ): ReturnType<PrismaModels['ThreadGenerationJob']['where']> {
    const untouchedSince = new Date(
      now.getTime() - GENERATION_LEASE_MS - GENERATION_STALE_GRACE_MS,
    );
    return models.ThreadGenerationJob.where({ status: ThreadGenerationStatus.RUNNING }).where(
      (job) =>
        or(
          job.leaseExpiresAt.lte(now),
          and(job.leaseExpiresAt.isNull(), job.updatedAt.lte(untouchedSince)),
        ),
    );
  }

  /**
   * Fails jobs that sat QUEUED longer than GENERATION_QUEUE_MAX_AGE_MS (an orphan whose
   * publication was never attached, or a queue that stopped draining). Each row is guarded by
   * its status and age, so a job claimed meanwhile is left alone and a repeat pass changes nothing.
   */
  async expireStaleQueuedJobs(): Promise<GenerationStaleJob[]> {
    const now = new Date();
    const cutoff = new Date(now.getTime() - GENERATION_QUEUE_MAX_AGE_MS);
    const overdue = (
      models: PrismaModels,
    ): ReturnType<PrismaModels['ThreadGenerationJob']['where']> =>
      models.ThreadGenerationJob.where({ status: ThreadGenerationStatus.QUEUED }).where((job) =>
        job.nextAttemptAt.lte(cutoff),
      );
    return this.prisma.transaction(async (tx) => {
      const stale = await overdue(tx.orm.public)
        .select('id', 'budgetId')
        .orderBy([(job) => job.nextAttemptAt.asc(), (job) => job.id.asc()])
        .limit(GENERATION_STALE_BATCH)
        .all();
      const expired: GenerationStaleJob[] = [];
      for (const job of stale) {
        const changed = await overdue(tx.orm.public).where({ id: job.id }).updateAndCount({
          status: ThreadGenerationStatus.FAILED,
          safeErrorCode: 'GENERATION_FAILED',
          failureSummary: STEP_QUEUE_EXPIRED_CODE,
          dispatchLeaseExpiresAt: null,
          completedAt: now,
        });
        if (changed === 1) expired.push({ jobId: job.id, budgetId: job.budgetId });
      }
      return expired;
    });
  }

  async saveResult(
    jobId: string,
    attempt: number,
    result: GenerationPipelineResult,
  ): Promise<boolean> {
    const evidence = result.evidenceBundle as JsonValue;
    const revision = {
      markdown: result.markdown,
      citations: result.citations,
      judge: result.judgeReview,
      critic: result.criticReview,
      ...(result.gapsDisclosed === true ? { gapsDisclosed: true } : {}),
      review: {
        draftHash: result.draftHash,
        authorConsensus: result.authorConsensus,
        authorAgreementPercent: result.authorAgreementPercent,
        ready: result.reviewReady,
        reasons: result.reviewReasons,
      },
    } as JsonValue;
    return this.prisma.transaction(async (tx) => {
      const saved = await tx.orm.public.ThreadGenerationJob.where({
        id: jobId,
        status: ThreadGenerationStatus.RUNNING,
        attemptCount: attempt,
      }).updateAndCount({
        status: ThreadGenerationStatus.WAITING_FOR_REVIEW,
        stage: ThreadGenerationStage.READY_FOR_REVIEW,
        evidenceBundle: evidence,
        evidenceBundleHash: result.evidenceHash,
        evidenceVersion: 1,
        round: result.rounds,
        leaseOwner: null,
        leaseExpiresAt: null,
        completedAt: new Date(),
      });
      if (saved !== 1) return false;
      await tx.orm.public.ThreadRevisionDraft.create({
        jobId,
        revision: 1,
        round: result.rounds,
        content: revision,
        contentHash: result.draftHash,
      });
      await tx.orm.public.ThreadGenerationCheckpoint.create({
        jobId,
        stage: ThreadGenerationStage.READY_FOR_REVIEW,
        round: result.rounds,
        data: { revision: 1, draftHash: result.draftHash },
        dataHash: result.draftHash,
      });
      await this.releaseWorkerSlot(tx, jobId);
      return true;
    });
  }

  async fail(jobId: string, attempt: number): Promise<void> {
    await this.prisma.transaction(async (tx) => {
      await tx.orm.public.ThreadGenerationJob.where({
        id: jobId,
        status: ThreadGenerationStatus.RUNNING,
      }).updateAndCount({
        status: ThreadGenerationStatus.FAILED,
        safeErrorCode: 'GENERATION_FAILED',
        leaseOwner: null,
        leaseExpiresAt: null,
        completedAt: new Date(),
      });
      await tx.orm.public.ThreadGenerationAttempt.where({
        jobId,
        attempt,
        finishedAt: null,
      }).updateAndCount({
        finishedAt: new Date(),
        outcome: 'FAILED',
        safeErrorCode: 'GENERATION_FAILED',
      });
      await this.releaseWorkerSlot(tx, jobId);
    });
  }

  async completeAttempt(jobId: string, attempt: number): Promise<void> {
    await this.prisma.transaction(async (tx) => {
      await tx.orm.public.ThreadGenerationAttempt.where({
        jobId,
        attempt,
        finishedAt: null,
      }).updateAndCount({ finishedAt: new Date(), outcome: 'WAITING_FOR_REVIEW' });
      await this.releaseWorkerSlot(tx, jobId);
    });
  }

  private async releaseWorkerSlot(tx: PrismaSession, jobId: string): Promise<void> {
    await tx.orm.public.ThreadGenerationWorkerSlot.where({ jobId }).updateAndCount({
      jobId: null,
      workerId: null,
      leaseExpiresAt: null,
      heartbeatAt: null,
    });
  }

  private revisionRequestForIdempotency(value: unknown): Record<string, unknown> {
    const parsed = z.record(z.string(), z.unknown()).safeParse(value);
    if (!parsed.success) return {};
    return {
      kind: parsed.data['kind'],
      ownerId: parsed.data['ownerId'],
      parentJobId: parsed.data['parentJobId'],
      idempotencyKey: parsed.data['idempotencyKey'],
      correlationId: parsed.data['correlationId'],
      spendCapMicroUsd: parsed.data['spendCapMicroUsd'],
      draft: parsed.data['draft'],
    };
  }

  private hashUserId(userId: string): string {
    return createHash('sha256').update(userId).digest('hex');
  }
}
