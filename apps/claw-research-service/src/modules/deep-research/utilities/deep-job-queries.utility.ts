import { and, not, or } from '@prisma/orm-postgres/orm-client';

import { ResearchJobStatus } from '../../../generated/prisma';
import {
  DEEP_JOB_ADMITTING_STAGE,
  DEEP_JOB_RELEASING_STAGE,
} from '../constants/deep-admission.constants';
import { DEEP_JOB_TX_TIMEOUT_MS } from '../constants/deep-research.constants';
import type { ResearchJobCondition } from '../types/deep-job-condition.types';
import { knownPricePolicy } from './deep-price-policy.utility';

/** Statuses in which no worker holds the job and nothing runs. They are never claimed, expired or swept as stale. */
export const PAUSED_JOB_STATUSES: ResearchJobStatus[] = [
  ResearchJobStatus.PAUSED_BUDGET,
  ResearchJobStatus.EXTENDING,
  ResearchJobStatus.PAUSED_OWNER,
  ResearchJobStatus.WAITING_REMOTE,
];

/**
 * A job that counts against its owner and the platform: it holds a count and a price until it ends, also while it is
 * paused. A paused job takes no worker slot.
 */
export const ACTIVE_JOB_STATUSES: ResearchJobStatus[] = [
  ResearchJobStatus.QUEUED,
  ResearchJobStatus.RUNNING,
  ResearchJobStatus.WRITING,
  ...PAUSED_JOB_STATUSES,
];

/** A job a worker may claim and run. A WRITING job waits for its report and is never claimed. */
export const RUNNABLE_JOB_STATUSES: ResearchJobStatus[] = [
  ResearchJobStatus.QUEUED,
  ResearchJobStatus.RUNNING,
];

/** A job that has ended: nothing more happens to it except its settlement and its deletion. */
export const FINISHED_JOB_STATUSES: ResearchJobStatus[] = [
  ResearchJobStatus.COMPLETED,
  ResearchJobStatus.COMPLETED_PARTIAL,
  ResearchJobStatus.CANCELLED,
  ResearchJobStatus.FAILED,
];

/** Rows written down by a start that auth-service has not yet answered: never shown, counted or run. */
export const PENDING_ADMISSION_STAGES: string[] = [
  DEEP_JOB_ADMITTING_STAGE,
  DEEP_JOB_RELEASING_STAGE,
];

/**
 * True while a start is unanswered or being given back. `stage` is shared with the planner (SEARCHING, GAPS,
 * WRITING, DONE), so a job is admitted when its stage is anything else: never test it for null.
 */
export function isPendingStage(stage: string | null): boolean {
  return stage !== null && PENDING_ADMISSION_STAGES.includes(stage);
}

/** Everything an owner may see: a start that was refused or is still unanswered is not a job. */
export const VISIBLE_JOB: ResearchJobCondition = (job) =>
  and(job.deletedAt.isNull(), or(job.stage.isNull(), job.stage.notIn(PENDING_ADMISSION_STAGES)));

export const DEEP_JOB_TX_OPTIONS = { timeout: DEEP_JOB_TX_TIMEOUT_MS };

/** A job nobody holds: never claimed, given back, or left by a worker whose lease ran out. */
export const unownedJob =
  (now: Date): ResearchJobCondition =>
  (job) =>
    or(job.leaseToken.isNull(), job.leaseUntil.lt(now));

/**
 * Due now, or waiting with a cancel or a "finish now" to carry out: neither waits out a back-off. A job of a price rule this
 * image does not run is not due here, so the job behind it is.
 */
export const dueJob =
  (now: Date): ResearchJobCondition =>
  (job) =>
    and(
      job.status.in(RUNNABLE_JOB_STATUSES),
      or(job.nextRunAt.lte(now), job.cancelRequested.eq(true), job.finishReason.isNotNull()),
      unownedJob(now)(job),
      knownPricePolicy()(job),
    );

/** A job that ended before it ran a single search does not count against any limit. */
export const NEVER_RAN_JOB: ResearchJobCondition = (job) =>
  and(
    job.status.in([ResearchJobStatus.CANCELLED, ResearchJobStatus.FAILED]),
    job.queriesUsed.eq(0),
  );

/** Counted against the daily limits: everything but a job that never ran. */
export const countedJob: ResearchJobCondition = (job) => not(NEVER_RAN_JOB(job));

/**
 * A job its owner may still open: not removed and its report not past its own expiry date. Checked on every read, so
 * an expired report is gone at once, however late the cleanup runs.
 */
export function readableJob(now: Date): ResearchJobCondition {
  return (job) =>
    and(VISIBLE_JOB(job), or(job.reportExpiresAt.isNull(), job.reportExpiresAt.gt(now)));
}
