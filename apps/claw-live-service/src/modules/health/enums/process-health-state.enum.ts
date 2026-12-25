/** What `/health` reports for a process. health-service reads these exact strings. */
export enum ProcessHealthState {
  UP = 'up',
  DOWN = 'down',
  /** This host does not run it: never an outage. */
  DISABLED = 'disabled',
}
