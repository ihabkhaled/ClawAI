/**
 * The abort reason of a Compare lane or a Consensus candidate that ran out of
 * time (2026-11-29).
 *
 * Its result is already "timed out" when this fires; aborting its signal with
 * this reason stops the provider request so the model stops generating, and
 * stops its tool loops. A typed reason tells it apart from a user Stop in logs
 * and specs.
 */
export class LaneTimeoutError extends Error {
  public readonly timeoutMs: number;

  constructor(timeoutMs: number) {
    super(`Model lane timed out after ${String(timeoutMs)}ms`);
    this.name = 'LaneTimeoutError';
    this.timeoutMs = timeoutMs;
  }
}
