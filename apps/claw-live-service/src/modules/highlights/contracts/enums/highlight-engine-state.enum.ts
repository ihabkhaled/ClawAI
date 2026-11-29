/** What the Highlight engine of this process is doing, as `GET /health` reports it. */
export enum HighlightEngineState {
  /** This process does not run the engine (LIVE_ROLE api). */
  OFF = 'off',
  /** The engine runs and claims jobs. */
  READY = 'ready',
  /** The engine is meant to run but is disabled, for example a stage has no handler. */
  DEGRADED = 'degraded',
}
