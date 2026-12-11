/** Mirrors research-service's background research (`/research/deep`, ADR-253). */
export enum DeepResearchJobStatus {
  QUEUED = 'QUEUED',
  RUNNING = 'RUNNING',
  COMPLETED = 'COMPLETED',
  CANCELLED = 'CANCELLED',
  FAILED = 'FAILED',
}

export enum DeepResearchReportStatus {
  WRITING = 'WRITING',
  READY = 'READY',
  UNAVAILABLE = 'UNAVAILABLE',
}

export enum DeepResearchStopReason {
  QUERY_CAP = 'QUERY_CAP',
  TIME_CAP = 'TIME_CAP',
  COST_CAP = 'COST_CAP',
  SATURATED = 'SATURATED',
  NO_NEW_QUERIES = 'NO_NEW_QUERIES',
  PROVIDERS_UNAVAILABLE = 'PROVIDERS_UNAVAILABLE',
  NO_SEARCH_PROVIDER = 'NO_SEARCH_PROVIDER',
  ALLOWANCE_USED = 'ALLOWANCE_USED',
  CANCELLED_BY_USER = 'CANCELLED_BY_USER',
  FEATURE_SWITCHED_OFF = 'FEATURE_SWITCHED_OFF',
  PLAN_NO_LONGER_ALLOWS = 'PLAN_NO_LONGER_ALLOWS',
  TOO_MANY_RESTARTS = 'TOO_MANY_RESTARTS',
  INTERNAL_ERROR = 'INTERNAL_ERROR',
}

export enum DeepResearchRefusal {
  SWITCHED_OFF = 'SWITCHED_OFF',
  NOT_ON_PLAN = 'NOT_ON_PLAN',
  PLAN_UNREADABLE = 'PLAN_UNREADABLE',
  ALREADY_RUNNING = 'ALREADY_RUNNING',
  QUEUE_FULL = 'QUEUE_FULL',
  PLATFORM_DAILY_LIMIT = 'PLATFORM_DAILY_LIMIT',
  TOO_MANY_STARTS = 'TOO_MANY_STARTS',
  MONTHLY_JOBS_USED = 'MONTHLY_JOBS_USED',
  PLATFORM_BUDGET = 'PLATFORM_BUDGET',
  USER_BUDGET = 'USER_BUDGET',
}

/** The number fields of the admin's platform settings. */
export enum DeepResearchSettingField {
  MAX_CONCURRENT_JOBS = 'maxConcurrentJobs',
  MAX_QUEUED_JOBS = 'maxQueuedJobs',
  MAX_ACTIVE_PER_USER = 'maxActiveJobsPerUser',
  PLATFORM_JOBS_PER_DAY = 'platformJobsPerDay',
  MAX_QUERIES_PER_JOB = 'maxQueriesPerJob',
  MAX_PAGES_PER_JOB = 'maxPagesPerJob',
  MAX_MINUTES_PER_JOB = 'maxMinutesPerJob',
  SEARCH_INTERVAL_MS = 'searchIntervalMs',
}

/** The number fields of one plan's row. */
export enum DeepResearchPlanField {
  MONTHLY_JOBS = 'monthlyJobs',
  MAX_QUERIES = 'maxQueries',
  MAX_PAGES = 'maxPages',
  MAX_MINUTES = 'maxMinutes',
}
