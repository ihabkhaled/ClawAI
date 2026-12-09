/** What the service decided an event or alert amounts to (wire values), most serious first. */
export enum WatchdogVerdict {
  INCIDENT = 'incident',
  ATTACK = 'attack',
  POSTURE = 'posture',
  OPERATIONAL = 'operational',
  ACTIVITY = 'activity',
}
