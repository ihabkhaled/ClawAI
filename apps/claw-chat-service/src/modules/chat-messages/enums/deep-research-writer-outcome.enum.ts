/** How one run of the Deep research writer ended, for logs and tests. */
export enum DeepResearchWriterOutcome {
  WRITTEN = 'written',
  PARTIAL = 'partial',
  /** No model could write; the chat holds the organised source list and the job ended without a report (released). */
  SOURCES_ONLY = 'sources-only',
  FAILED = 'failed',
  ALREADY_DONE = 'already-done',
  BUSY = 'busy',
  JOB_GONE = 'job-gone',
  REFUSED_FOREIGN = 'refused-foreign',
  /** The job follows a price rule that needs a funding grant and there is none: no model is called. */
  REFUSED_NO_GRANT = 'refused-no-grant',
}

/** How the section loop ended. `FAILED` = a model that could not write; `LIMIT` = the user's allowance ran out. */
export enum DeepResearchLoopEnd {
  COMPLETE = 'complete',
  STOPPED = 'stopped',
  LIMIT = 'limit',
  FAILED = 'failed',
  LOST_LOCK = 'lost-lock',
}

/** What `rewrite` tells the caller: started in the background, or why it did not start. */
export enum DeepResearchRewriteResult {
  STARTED = 'started',
  SOURCES_GONE = 'sources-gone',
  BUSY = 'busy',
}

/** Why a message cannot be written into, when the writer checks its target. */
export enum DeepResearchTargetCheck {
  GONE = 'gone',
  FOREIGN = 'foreign',
}

/** The closing parts the writer asks for after the sections. */
export enum DeepResearchClosingPart {
  DISAGREEMENTS = 'disagreements',
  UNVERIFIED = 'unverified',
  SUMMARY = 'summary',
}
