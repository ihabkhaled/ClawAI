import { type Prisma, ResearchJobStatus } from '../../../generated/prisma';
import {
  DEEP_JOB_ADMITTING_STAGE,
  DEEP_JOB_RELEASING_STAGE,
} from '../constants/deep-admission.constants';
import {
  DEEP_JOB_TX_MAX_WAIT_MS,
  DEEP_JOB_TX_TIMEOUT_MS,
} from '../constants/deep-research.constants';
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
export const VISIBLE_JOB: Prisma.ResearchJobWhereInput = {
  deletedAt: null,
  OR: [{ stage: null }, { stage: { notIn: PENDING_ADMISSION_STAGES } }],
};

export const DEEP_JOB_TX_OPTIONS = {
  maxWait: DEEP_JOB_TX_MAX_WAIT_MS,
  timeout: DEEP_JOB_TX_TIMEOUT_MS,
};

/** A job nobody holds: never claimed, given back, or left by a worker whose lease ran out. */
export const unownedJob = (now: Date): Prisma.ResearchJobWhereInput => ({
  OR: [{ leaseToken: null }, { leaseUntil: { lt: now } }],
});

/**
 * Due now, or waiting with a cancel or a "finish now" to carry out: neither waits out a back-off. A job of a price rule this
 * image does not run is not due here, so the job behind it is.
 */
export const dueJob = (now: Date): Prisma.ResearchJobWhereInput => ({
  status: { in: RUNNABLE_JOB_STATUSES },
  AND: [
    {
      OR: [{ nextRunAt: { lte: now } }, { cancelRequested: true }, { finishReason: { not: null } }],
    },
    unownedJob(now),
    knownPricePolicy(),
  ],
});

/** A job that ended before it ran a single search does not count against any limit. */
export const NEVER_RAN_JOB: Prisma.ResearchJobWhereInput = {
  status: { in: [ResearchJobStatus.CANCELLED, ResearchJobStatus.FAILED] },
  queriesUsed: 0,
};

/**
 * A job its owner may still open: not removed and its report not past its own expiry date. Checked on every read, so
 * an expired report is gone at once, however late the cleanup runs.
 */
export function readableJob(now: Date): Prisma.ResearchJobWhereInput {
  // AND, never OR at the top: the visibility rule already has its own OR, which must stay.
  return {
    ...VISIBLE_JOB,
    AND: [{ OR: [{ reportExpiresAt: null }, { reportExpiresAt: { gt: now } }] }],
  };
}
