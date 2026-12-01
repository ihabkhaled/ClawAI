/** How the research cost report groups the ledger (research-service `groupBy`). */
export enum ResearchCostGroupBy {
  USER = 'user',
  THREAD = 'thread',
}

/** What a row of the per-Thread report refers to. */
export enum ResearchThreadRefKind {
  CHAT_THREAD = 'CHAT_THREAD',
  JOB = 'JOB',
}
