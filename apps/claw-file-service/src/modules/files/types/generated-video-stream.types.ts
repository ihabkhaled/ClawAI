/** What staging a request body to disk needs besides the body and the file. */
export type StagedBodyOptions = {
  /** The exact length the sender promised; any other length is refused. */
  declaredBytes: number;
  /** A body that sends nothing for this long ends the upload. */
  idleMs: number;
  /** Aborts everything (the deadline). */
  signal: AbortSignal;
};
