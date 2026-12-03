// Mirrors research-service `ResearchWorkflowKind` and `ResearchRunStatus` (prisma schema), the two
// values a stored run carries.
export enum ResearchWorkflowKind {
  SEARCH_ONLY = 'SEARCH_ONLY',
  SEARCH_THEN_FETCH = 'SEARCH_THEN_FETCH',
  SEARCH_FETCH_EXTRACT = 'SEARCH_FETCH_EXTRACT',
  REPO_CLONE_ANALYZE = 'REPO_CLONE_ANALYZE',
  SITE_CRAWL = 'SITE_CRAWL',
}

export enum ResearchRunStatus {
  RUNNING = 'RUNNING',
  COMPLETED = 'COMPLETED',
  FAILED = 'FAILED',
}
