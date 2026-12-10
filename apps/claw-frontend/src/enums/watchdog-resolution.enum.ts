/** How an operator closed an alert, as the watchdog service spells it. */
export enum WatchdogResolution {
  FALSE_POSITIVE = 'false-positive',
  HANDLED = 'handled',
}
