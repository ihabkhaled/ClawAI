/** Why the engine aborted a job's signal. The reason decides what the engine writes afterwards. */
export enum HighlightAbortReason {
  /** Another holder, an unwritable job or a lease that could not be renewed: write nothing more. */
  LEASE_LOST = 'LEASE_LOST',
  /** The user or an admin cancelled the job. */
  CANCEL = 'CANCEL',
  /** The job is being deleted. */
  DELETE = 'DELETE',
  /** This process is stopping. */
  SHUTDOWN = 'SHUTDOWN',
  /** The active policy turned the feature off (or cannot be read): stop and keep the job. */
  HELD = 'HELD',
}
