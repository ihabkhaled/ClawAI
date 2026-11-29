/** How one pass over a stage, or over one wave of its units, ended. */
export enum HighlightStageResultKind {
  /** The stage (or the wave) ended; carry on with the next one. */
  NEXT = 'NEXT',
  /** A unit asked to pause the job. */
  PAUSE = 'PAUSE',
  /** Only retry backoffs are left: free the slot until the first one is due. */
  WAIT = 'WAIT',
  /** A required stage failed: the job fails. */
  FAIL = 'FAIL',
  /** The job went back to the stage that rebuilds a missing file: leave this stage open. */
  REWOUND = 'REWOUND',
  /** The signal aborted; the abort reason decides what happens. */
  INTERRUPTED = 'INTERRUPTED',
}
