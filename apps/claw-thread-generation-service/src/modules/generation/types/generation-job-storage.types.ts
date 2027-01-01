import type {
  ThreadGenerationAttempt,
  ThreadGenerationJob,
  ThreadGenerationStatus,
  ThreadModelCommunication,
  ThreadRevisionDraft,
} from '../../../generated/prisma';
import type {
  BUDGET_CLOSURE_COLUMNS,
  DELETABLE_COLUMNS,
  OWNER_STATE_COLUMNS,
  PROGRESS_JOB_COLUMNS,
  RETRY_SOURCE_COLUMNS,
  REVISION_PARENT_COLUMNS,
  UNREPORTED_FAILURE_COLUMNS,
} from '../constants/generation-job-select.constants';

import { type GenerationJobStorageResult } from '../../../common/enums/generation-job-storage-result.enum';

export type GenerationJobStorageResponse =
  | {
      result: GenerationJobStorageResult.SUCCESS;
      job: ThreadGenerationJob;
    }
  | {
      result:
        | GenerationJobStorageResult.CONFLICT
        | GenerationJobStorageResult.RETRY_CONFLICT
        | GenerationJobStorageResult.STORAGE_ERROR
        | GenerationJobStorageResult.ACCOUNT_DELETED;
    };

export type GenerationJobIdempotencyResponse =
  | {
      result: GenerationJobStorageResult.SUCCESS;
      job: Pick<ThreadGenerationJob, 'id' | 'ownerId' | 'request' | 'status' | 'correlationId'>;
    }
  | { result: GenerationJobStorageResult.CONFLICT };

type JobColumns<Columns extends ReadonlyArray<keyof ThreadGenerationJob>> = Pick<
  ThreadGenerationJob,
  Columns[number]
>;

export type GenerationJobRow = ThreadGenerationJob;
export type GenerationJobRevisionParent = JobColumns<typeof REVISION_PARENT_COLUMNS>;
export type GenerationJobOwnerState = JobColumns<typeof OWNER_STATE_COLUMNS> & {
  revisions: Pick<ThreadRevisionDraft, 'content'>[];
};
export type GenerationJobProgressRow = JobColumns<typeof PROGRESS_JOB_COLUMNS>;
export type GenerationJobRetrySource = JobColumns<typeof RETRY_SOURCE_COLUMNS>;
export type GenerationJobDeletable = JobColumns<typeof DELETABLE_COLUMNS>;
export type GenerationJobDispatchable = Pick<ThreadGenerationJob, 'id'>;
export type GenerationJobBudgetClosure = JobColumns<typeof BUDGET_CLOSURE_COLUMNS>;
export type GenerationJobUnreportedFailure = JobColumns<typeof UNREPORTED_FAILURE_COLUMNS> & {
  attempts: Pick<ThreadGenerationAttempt, 'startedAt'>[];
};

export type GenerationResumeState = {
  evidenceBundle: GenerationJobRow['evidenceBundle'] | undefined;
  evidenceBundleHash: string | null | undefined;
  communications: Pick<
    ThreadModelCommunication,
    'role' | 'round' | 'evidenceBundleHash' | 'output'
  >[];
};

export type GenerationCancellationState = {
  status: ThreadGenerationStatus;
  queued: boolean;
  budgetId?: string;
};

export type GenerationEnqueueResult = { jobId: string; status: string };
export type GenerationJobDispatchView = Pick<GenerationJobRow, 'id' | 'status' | 'correlationId'>;

export type LeaseMonitor = {
  /** Aborts once the job is cancelled or its lease is lost. */
  signal: AbortSignal;
  isLost: () => boolean;
  markLost: () => void;
  stop: () => void;
};

/** What one failed budget close did to the job's retry bookkeeping. */
export type GenerationBudgetCloseFailureState = { attempts: number; abandoned: boolean };

export type GenerationStaleJob = { jobId: string; budgetId: string };
