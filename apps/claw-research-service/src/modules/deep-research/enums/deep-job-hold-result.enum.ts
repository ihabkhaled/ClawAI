/** What asking for one paid call's hold came to. Only `HELD` lets the call be sent. */
export enum DeepJobHoldResult {
  HELD = 'HELD',
  /** The job's money cap has no room for it, or the worker no longer holds the job. */
  NO_ROOM = 'NO_ROOM',
  /** This call already has a row that was not released: it may have run, so it is never sent again. */
  REPEAT = 'REPEAT',
}
