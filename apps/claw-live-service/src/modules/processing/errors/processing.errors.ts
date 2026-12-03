/** A fenced write found the lease taken over, the run stopped or tombstoned: the worker must exit. */
export class LeaseLostError extends Error {
  constructor() {
    super('LIVE_LEASE_LOST');
    this.name = 'LeaseLostError';
  }
}

/**
 * A source failure that cannot change by polling again (an infected or unusable recording, a recording over the size the
 * scan takes): the run ends at once, as FAILED, instead of after WORKER_MAX_POLL_FAILURES polls. The message is a code.
 */
export class LiveRunFatalError extends Error {
  constructor(code: string) {
    super(code);
    this.name = 'LiveRunFatalError';
  }
}

/** A platform-paid model call produced nothing usable. A code, never provider text. */
export class LiveModelError extends Error {
  /** @param costMicroUsd what the platform paid the attempts that were billed and answered nothing. */
  constructor(
    readonly code: string,
    readonly costMicroUsd = 0,
  ) {
    super(code);
    this.name = 'LiveModelError';
  }
}
