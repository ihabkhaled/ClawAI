export const REVISION_PARENT_COLUMNS = [
  'id',
  'ownerId',
  'sourceThreadId',
  'sourceSnapshot',
  'sourceSnapshotHash',
  'evidenceBundle',
  'evidenceBundleHash',
  'evidenceVersion',
  'request',
  'publicIntentVersion',
  'publicIntentAt',
] as const;

export const OWNER_STATE_COLUMNS = ['id', 'status', 'stage', 'round', 'safeErrorCode'] as const;

export const PROGRESS_JOB_COLUMNS = [
  'id',
  'status',
  'stage',
  'round',
  'attemptCount',
  'spentMicroCredits',
  'budgetCloseStatus',
  'spendCapMicroUsd',
  'sourceThreadId',
  'safeErrorCode',
  'request',
  'createdAt',
  'updatedAt',
  'nextAttemptAt',
] as const;

export const RETRY_SOURCE_COLUMNS = [
  'id',
  'status',
  'request',
  'sourceSnapshot',
  'sourceSnapshotHash',
] as const;

export const DELETABLE_COLUMNS = ['id', 'status', 'budgetClosedAt', 'retriedFromJobId'] as const;

export const BUDGET_CLOSURE_COLUMNS = ['id', 'budgetId', 'status'] as const;

export const UNREPORTED_FAILURE_COLUMNS = [
  'id',
  'ownerId',
  'correlationId',
  'stage',
  'attemptCount',
  'safeErrorCode',
  'failureSummary',
  'sourceSnapshotHash',
  'budgetCloseStatus',
  'request',
  'createdAt',
  'completedAt',
  'updatedAt',
] as const;
