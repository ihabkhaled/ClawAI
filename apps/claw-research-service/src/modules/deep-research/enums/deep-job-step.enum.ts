/** What the worker does after one slice of a job. */
export enum DeepJobStep {
  CONTINUE = 'CONTINUE',
  STOP = 'STOP',
  BACKOFF = 'BACKOFF',
  /** Another worker (or a cancel) owns the job now: write nothing. */
  LOST = 'LOST',
}
