/** The chat surfaces that can run on a Deep research job's sources (ADR-307). Judge and critic ride inside Compare. */
export enum DeepResearchSurfaceKind {
  COMPARE = 'compare',
  CONSENSUS = 'consensus',
  ESCALATION = 'escalation',
  REPAIR = 'repair',
  DECOMPOSE = 'decompose',
  BEST_OF_N = 'best-of-n',
  VERIFY = 'verify',
  COST_ENSEMBLE = 'cost-ensemble',
  ROLE_PACK = 'role-pack',
  PIPELINE = 'pipeline',
}

/** How a surface's run of one job's sources ended, for logs and tests. */
export enum DeepResearchSurfaceOutcome {
  STARTED = 'started',
  NOT_A_SURFACE = 'not-a-surface',
  ALREADY_DONE = 'already-done',
  BUSY = 'busy',
  NO_SOURCES = 'no-sources',
  JOB_GONE = 'job-gone',
  CHAT_GONE = 'chat-gone',
  RUN_REFUSED = 'run-refused',
}

/** What `rerun` tells the caller. */
export enum DeepResearchSurfaceRerunResult {
  NOT_A_SURFACE = 'not-a-surface',
  STARTED = 'started',
  SOURCES_GONE = 'sources-gone',
  BUSY = 'busy',
}
