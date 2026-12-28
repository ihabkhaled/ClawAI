/** Derived result of an attack outcome, adjusted by the event or alert kind. */
export enum WatchdogAttackResult {
  SUCCEEDED = 'SUCCEEDED',
  FAILED = 'FAILED',
  CANNOT_PROVE = 'CANNOT_PROVE',
}
