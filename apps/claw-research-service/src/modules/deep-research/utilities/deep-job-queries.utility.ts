import { type Prisma, ResearchJobStatus } from '../../../generated/prisma';
import {
  DEEP_JOB_TX_MAX_WAIT_MS,
  DEEP_JOB_TX_TIMEOUT_MS,
} from '../constants/deep-research.constants';

/** The query fragments every job read and write shares. */
export const ACTIVE_JOB_STATUSES: ResearchJobStatus[] = [
  ResearchJobStatus.QUEUED,
  ResearchJobStatus.RUNNING,
];

export const DEEP_JOB_TX_OPTIONS = {
  maxWait: DEEP_JOB_TX_MAX_WAIT_MS,
  timeout: DEEP_JOB_TX_TIMEOUT_MS,
};

/** A job nobody holds: never claimed, given back, or left by a worker whose lease ran out. */
export const unownedJob = (now: Date): Prisma.ResearchJobWhereInput => ({
  OR: [{ leaseToken: null }, { leaseUntil: { lt: now } }],
});

/** Due now, or waiting with a cancel to carry out: a cancel never waits out a back-off. */
export const dueJob = (now: Date): Prisma.ResearchJobWhereInput => ({
  status: { in: ACTIVE_JOB_STATUSES },
  AND: [{ OR: [{ nextRunAt: { lte: now } }, { cancelRequested: true }] }, unownedJob(now)],
});

/** A job that ended before it ran a single search does not count against any limit. */
export const NEVER_RAN_JOB: Prisma.ResearchJobWhereInput = {
  status: { in: [ResearchJobStatus.CANCELLED, ResearchJobStatus.FAILED] },
  queriesUsed: 0,
};
