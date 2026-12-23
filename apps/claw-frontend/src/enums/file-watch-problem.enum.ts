/** Why the file card stopped watching a job that never reached an end state; the value is its text key. */
export enum FileWatchProblem {
  STALLED = 'stalled',
  UNAVAILABLE = 'unavailable',
}
