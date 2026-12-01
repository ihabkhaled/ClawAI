/** Why a job may not start. The HTTP error code is `DEEP_RESEARCH_<value>`. */
export enum DeepJobRefusal {
  SWITCHED_OFF = 'SWITCHED_OFF',
  NOT_ON_PLAN = 'NOT_ON_PLAN',
  PLAN_UNREADABLE = 'PLAN_UNREADABLE',
  ALREADY_RUNNING = 'ALREADY_RUNNING',
  QUEUE_FULL = 'QUEUE_FULL',
  PLATFORM_DAILY_LIMIT = 'PLATFORM_DAILY_LIMIT',
  /** Too many starts by this user today, cancelled ones included. */
  TOO_MANY_STARTS = 'TOO_MANY_STARTS',
  MONTHLY_JOBS_USED = 'MONTHLY_JOBS_USED',
  PLATFORM_BUDGET = 'PLATFORM_BUDGET',
  USER_BUDGET = 'USER_BUDGET',
}
