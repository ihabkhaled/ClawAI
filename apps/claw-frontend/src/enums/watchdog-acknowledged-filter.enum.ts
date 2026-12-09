/** `acknowledged=` of the alert search; the value is the wire word. Open alerts are the default view. */
export enum WatchdogAcknowledgedFilter {
  OPEN = 'false',
  ACKNOWLEDGED = 'true',
  ALL = 'all',
}
