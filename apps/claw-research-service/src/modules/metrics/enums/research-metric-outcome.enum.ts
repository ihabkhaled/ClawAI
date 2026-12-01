/** Bounded metric labels (rules/19). */
export enum ResearchCallOutcome {
  OK = 'ok',
  FAILED = 'failed',
}

export enum ResearchFetchOutcome {
  SERVED = 'served',
  CACHED = 'cached',
  FAILED = 'failed',
  /** robots.txt said no: nothing was fetched. */
  REFUSED = 'refused',
}

export enum ResearchRunMetricOutcome {
  COMPLETED = 'completed',
  FAILED = 'failed',
}
