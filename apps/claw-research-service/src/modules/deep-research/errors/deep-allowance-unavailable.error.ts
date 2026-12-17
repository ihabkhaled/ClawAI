/**
 * The billing service gave no usable answer. The outcome of the call is unknown, so it is never a yes.
 * `outage` says the whole service is out of reach (network, timeout, 502/503/504, a missing route, a refused
 * token): a round of work stops. When it is false only this call was refused: the round goes on with the next job.
 */
export class DeepAllowanceUnavailableError extends Error {
  constructor(
    readonly why: string,
    readonly outage: boolean = true,
  ) {
    super(`deep research allowance unavailable: ${why}`);
    this.name = 'DeepAllowanceUnavailableError';
  }
}
