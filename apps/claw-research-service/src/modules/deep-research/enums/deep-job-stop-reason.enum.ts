/** Why a background research job ended. Stored on the job and shown to its owner. */
export enum DeepJobStopReason {
  QUERY_CAP = 'QUERY_CAP',
  TIME_CAP = 'TIME_CAP',
  COST_CAP = 'COST_CAP',
  /** The job read as many pages as its size allows. */
  PAGE_CAP = 'PAGE_CAP',
  /** Many queries in a row found no page the job did not already have. */
  SATURATED = 'SATURATED',
  NO_NEW_QUERIES = 'NO_NEW_QUERIES',
  PROVIDERS_UNAVAILABLE = 'PROVIDERS_UNAVAILABLE',
  NO_SEARCH_PROVIDER = 'NO_SEARCH_PROVIDER',
  /** The owner's web search or page read allowance ran out. */
  ALLOWANCE_USED = 'ALLOWANCE_USED',
  CANCELLED_BY_USER = 'CANCELLED_BY_USER',
  /** The owner asked for the report from what was found so far. */
  FINISHED_BY_USER = 'FINISHED_BY_USER',
  FEATURE_SWITCHED_OFF = 'FEATURE_SWITCHED_OFF',
  PLAN_NO_LONGER_ALLOWS = 'PLAN_NO_LONGER_ALLOWS',
  TOO_MANY_RESTARTS = 'TOO_MANY_RESTARTS',
  INTERNAL_ERROR = 'INTERNAL_ERROR',
  /** The report writer sent nothing in time, or said it failed: the job ends with its source list and notes. */
  REPORT_NOT_WRITTEN = 'REPORT_NOT_WRITTEN',
  /** The text needs the owner's consent and none is stored for it: nothing was sent. */
  CONSENT_MISSING = 'CONSENT_MISSING',
}
