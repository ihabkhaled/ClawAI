/** What the watchdog's last self-test says. NEVER is not a pass. */
export enum WatchdogSelfTestStatus {
  PASSED = 'passed',
  FAILED = 'failed',
  NEVER = 'never',
}
