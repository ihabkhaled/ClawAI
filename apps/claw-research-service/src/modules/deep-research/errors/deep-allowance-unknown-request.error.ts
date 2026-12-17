/** auth-service has no admission for this request id, so a CONSUME has nothing to consume. Never a retry. */
export class DeepAllowanceUnknownRequestError extends Error {
  constructor(readonly requestId: string) {
    super('deep research allowance does not know the request');
    this.name = 'DeepAllowanceUnknownRequestError';
  }
}
