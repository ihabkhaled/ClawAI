/** How the service describes a watcher that is not reporting (ADR-284). */
export enum WatchdogWatcherState {
  IDLE = 'idle',
  SILENCED = 'silenced',
}
