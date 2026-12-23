/**
 * An earlier delivery of this turn is still making its file. Not a failure: the turn is delivered
 * again after `retryAfterMs`, when that run has ended or its hold can be taken over.
 */
export class FileStillRunningError extends Error {
  constructor(
    readonly retryAfterMs: number,
    /** Said to the user when the wait is over and there is still no file, in their language. */
    readonly notFinished: string,
  ) {
    super(notFinished);
    this.name = 'FileStillRunningError';
  }
}
