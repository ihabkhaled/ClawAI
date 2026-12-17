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

/** The outcome of one Deep research page read, search request or job (K1-K3). Admin-only; never in a reply. */
export enum DeepResearchMeasure {
  OK = 'ok',
  FAILED = 'failed',
}

/** How a Deep research job ended, for the job success measure (K3). */
export enum DeepResearchJobOutcome {
  COMPLETED = 'completed',
  PARTIAL = 'partial',
  FAILED = 'failed',
  CANCELLED = 'cancelled',
}
