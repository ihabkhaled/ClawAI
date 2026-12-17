export enum VendorReadFailure {
  OUT_OF_CREDIT = 'OUT_OF_CREDIT',
  RATE_LIMITED = 'RATE_LIMITED',
  REJECTED = 'REJECTED',
  TIMED_OUT = 'TIMED_OUT',
  RUN_FAILED = 'RUN_FAILED',
  ABORTED = 'ABORTED',
  UNREADABLE = 'UNREADABLE',
  TOO_LARGE = 'TOO_LARGE',
  UNREACHABLE = 'UNREACHABLE',
  BLOCKED = 'BLOCKED',
}

/**
 * What a vendor call failed with. The message is a fixed sentence: never the URL (it can hold a key), a header,
 * the input or any of the vendor's reply. Where the vendor answered with a status the message names it as
 * `HTTP nnn`, the form the search execution already classifies. `costMicroUsd` is what the failed call may still
 * have been charged (a run that was started and then abandoned), so the money is settled honestly.
 */
export class VendorReadError extends Error {
  constructor(
    readonly failure: VendorReadFailure,
    message: string,
    readonly costMicroUsd: number = 0,
  ) {
    super(message);
    this.name = failure === VendorReadFailure.TIMED_OUT ? 'TimeoutError' : 'VendorReadError';
  }
}
