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
  /** The monthly count is used and the credit does not cover one job (402). */
  NO_CREDIT_OR_LIMIT = 'NO_CREDIT_OR_LIMIT',
  EMAIL_NOT_VERIFIED = 'EMAIL_NOT_VERIFIED',
  ACCOUNT_TOO_NEW = 'ACCOUNT_TOO_NEW',
  /** A bought budget outside the range the administrator allows (400, ADR-311). */
  BUDGET_OUT_OF_RANGE = 'BUDGET_OUT_OF_RANGE',
  PLATFORM_BUDGET = 'PLATFORM_BUDGET',
  USER_BUDGET = 'USER_BUDGET',
}
