/** What the worker does after one slice of a job. */
export enum DeepJobStep {
  CONTINUE = 'CONTINUE',
  STOP = 'STOP',
  BACKOFF = 'BACKOFF',
  /** The accepted limit is used up and more money would help: the job leaves the worker and its owner decides. */
  PAUSE = 'PAUSE',
  /** The owner asked for a pause: the job leaves the worker until they resume it. */
  PAUSE_FOR_OWNER = 'PAUSE_FOR_OWNER',
  /** Another worker (or a cancel) owns the job now: write nothing. */
  LOST = 'LOST',
}
