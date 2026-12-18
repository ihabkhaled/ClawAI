/** Where a Deep research chat message stands, kept in its `deepResearch` metadata (ADR-307). */
export enum DeepResearchMessageState {
  /** Research-service is searching and reading; the report is not being written yet. */
  RESEARCHING = 'RESEARCHING',
  /** The sources are ready and chat-service is writing the report. */
  WRITING = 'WRITING',
  WRITTEN = 'WRITTEN',
  /** Some sections are written; the user's limit or a failure ended the report early. */
  PARTIAL = 'PARTIAL',
  /** No report could be written; research-service ends the job with its source list. */
  FAILED = 'FAILED',
}

/** What `startFromMessage` can tell the interface about the model before a job starts. */
export enum DeepResearchModelWarning {
  SMALL_CONTEXT = 'SMALL_CONTEXT',
  SMALL_OUTPUT = 'SMALL_OUTPUT',
  UNKNOWN_LIMITS = 'UNKNOWN_LIMITS',
  /** The model's measured streaming speed is below the admin's threshold, so a long report takes it a long time. */
  SLOW_STREAMING = 'SLOW_STREAMING',
}
