/** A reply from auth-service that was not a success; the status tells a retry from a refusal. */
export class PaygMeterHttpError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = 'PaygMeterHttpError';
  }
}
