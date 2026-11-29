/**
 * One signal that aborts when either input does: the run's own controller
 * (Stop, a replaced run) or a caller's signal (a Compare lane that timed out).
 * With no caller signal the run's own signal is returned unchanged, so every
 * path without one behaves exactly as before.
 */
export function withCallerAbort(own: AbortSignal, caller: AbortSignal | undefined): AbortSignal {
  return caller === undefined ? own : AbortSignal.any([own, caller]);
}
