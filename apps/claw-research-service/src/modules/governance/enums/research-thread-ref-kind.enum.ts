/** What a row of the per-Thread cost report refers to. */
export enum ResearchThreadRefKind {
  CHAT_THREAD = 'CHAT_THREAD',
  /** A background job's reference: a Threads generation job sends no chat thread. */
  JOB = 'JOB',
}
