/** What became of a `watchdog_actions` row. SIMULATED is every dry-run entry, regardless of what it would have
 * done — the admin reviews those before auto-action is ever switched on for real. */
export enum WatchdogActionOutcome {
  SIMULATED = 'SIMULATED',
  SUCCEEDED = 'SUCCEEDED',
  FAILED = 'FAILED',
}
