/** Mirrors research-service's background research (`/research/deep`, ADR-253). */
export enum DeepResearchJobStatus {
  QUEUED = 'QUEUED',
  RUNNING = 'RUNNING',
  /** Sources are ready and the owner's chat model is writing the report. */
  WRITING = 'WRITING',
  /** More budget is being taken for the job. */
  EXTENDING = 'EXTENDING',
  /** The job waits for its owner: the spending limit was reached. */
  PAUSED_BUDGET = 'PAUSED_BUDGET',
  PAUSED_OWNER = 'PAUSED_OWNER',
  WAITING_REMOTE = 'WAITING_REMOTE',
  COMPLETED = 'COMPLETED',
  /** Delivered with gaps. */
  COMPLETED_PARTIAL = 'COMPLETED_PARTIAL',
  CANCELLED = 'CANCELLED',
  FAILED = 'FAILED',
}

/** Why a job waits (`pause.reason`). */
export enum DeepResearchPauseReason {
  BUDGET_REACHED = 'BUDGET_REACHED',
  OWNER = 'OWNER',
  CONSENT = 'CONSENT',
  PROVIDER_OUTAGE = 'PROVIDER_OUTAGE',
  BUSY = 'BUSY',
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
  PAGE_CAP = 'PAGE_CAP',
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
  CONSENT_MISSING = 'CONSENT_MISSING',
}

export enum DeepResearchRefusal {
  SWITCHED_OFF = 'SWITCHED_OFF',
  NOT_ON_PLAN = 'NOT_ON_PLAN',
  PLAN_UNREADABLE = 'PLAN_UNREADABLE',
  ALREADY_RUNNING = 'ALREADY_RUNNING',
  QUEUE_FULL = 'QUEUE_FULL',
  PLATFORM_DAILY_LIMIT = 'PLATFORM_DAILY_LIMIT',
  TOO_MANY_STARTS = 'TOO_MANY_STARTS',
  PLATFORM_BUDGET = 'PLATFORM_BUDGET',
  USER_BUDGET = 'USER_BUDGET',
  /** The monthly count is used and the credit does not cover one job (ADR-307). */
  NO_CREDIT_OR_LIMIT = 'NO_CREDIT_OR_LIMIT',
  EMAIL_NOT_VERIFIED = 'EMAIL_NOT_VERIFIED',
  ACCOUNT_TOO_NEW = 'ACCOUNT_TOO_NEW',
  /** The budget picked is outside the range the server allows. */
  BUDGET_OUT_OF_RANGE = 'BUDGET_OUT_OF_RANGE',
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

/** Who may use Deep research: the main switch has three states (research-service `availability`). */
export enum DeepResearchAvailability {
  OFF = 'OFF',
  ADMINS = 'ADMINS',
  EVERYONE = 'EVERYONE',
}

/** The number fields of one plan's row. */
export enum DeepResearchPlanField {
  MAX_QUERIES = 'maxQueries',
  MAX_PAGES = 'maxPages',
  MAX_MINUTES = 'maxMinutes',
}

export enum DeepResearchHubCheckState {
  OK = 'ok',
  TODO = 'todo',
  UNKNOWN = 'unknown',
}

export enum DeepResearchHubCheckId {
  KEYS = 'keys',
  MODELS = 'models',
  WORKER = 'worker',
  SWITCH = 'switch',
}

export enum DeepResearchHubLinkId {
  PRICE = 'price',
  RESEARCH_SETTINGS = 'researchSettings',
  MODELS = 'models',
  KEYS = 'keys',
  CATALOGUE = 'catalogue',
  DASHBOARD = 'dashboard',
  PLANS = 'plans',
}

/** What the privacy check found in a question. */
export enum DeepResearchDisclosureCategory {
  CREDENTIAL = 'CREDENTIAL',
  PERSONAL = 'PERSONAL',
  HEALTH_MONEY = 'HEALTH_MONEY',
  CONFIDENTIAL = 'CONFIDENTIAL',
}
