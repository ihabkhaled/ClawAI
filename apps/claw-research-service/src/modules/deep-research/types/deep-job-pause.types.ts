import type { DeepResearchExtendRefusal } from '@claw/shared-types';

import type { DeepJobStopReason } from '../enums/deep-job-stop-reason.enum';
import type { DeepJobOptionTerms } from './deep-job-option.types';
import type { DeepJobBounds } from './deep-discovery.types';
import type { DeepJobRunLimits, DeepJobSettings } from './deep-research.types';

/** One exact pause of one job. Every change of a pause names it, so an answer to an older one changes nothing. */
export type DeepJobPauseRef = { jobId: string; pauseId: string; revision: number };

/** More budget asked of auth-service. The key repeats with every ask, so there is at most one charge. */
export type DeepJobTopUp = { key: string; addMicroUsd: number };

export type DeepJobStopAtLimit = {
  jobId: string;
  leaseToken: string;
  pauseId: string;
  decisionHours: number;
  /** Set when the owner accepted a second limit at the start: it is asked for at once. */
  topUp: DeepJobTopUp | null;
};

/** What auth-service answered to an applied top-up, as it is stored on the job. */
export type DeepJobNewBudget = {
  totalMicroUsd: number;
  maxCostMicroUsd: number;
  optionCaps: DeepJobOptionTerms[] | null;
};

/** The money columns of a job as they are before its limit is raised, read under its row lock. */
export type DeepJobBudgetBefore = {
  maxCost: bigint | null;
  reserve: bigint;
  optionCaps: unknown;
  runId: string;
};

/** The platform's own limit on a month of Deep research; null = none. */
export type DeepPlatformLimit = { limitMicroUsd: number | null; monthStart: Date };

/** A paused job taken by one caller, who then ends it. */
export type DeepJobPauseTake = {
  leaseToken: string;
  leaseUntil: Date;
  /** The reason the job goes to its report with; null = it is cancelled. */
  finishReason: DeepJobStopReason | null;
  /** Only when nobody answered in time, by the database's clock. */
  overdueOnly: boolean;
};

export type DeepJobTopUpOutcome = {
  /** False: the pause was already decided another way. */
  accepted: boolean;
  /** True: the platform's monthly limit leaves no room, and nothing was asked. */
  noRoom: boolean;
  /** Why auth-service said no; the job waits for its owner again. */
  refusal: DeepResearchExtendRefusal | null;
};

/** What decides whether a job that stopped asks its owner for money. */
export type DeepJobPauseCheck = {
  settings: DeepJobSettings;
  limits: Pick<DeepJobRunLimits, 'maxResumes' | 'maxConsecutiveFailures' | 'maxDryQueries'>;
  bounds: DeepJobBounds;
};
