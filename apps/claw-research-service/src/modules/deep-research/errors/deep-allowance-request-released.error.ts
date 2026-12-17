/** auth-service refused an admit because this request id was already released: nothing held, nothing charged. */
export class DeepAllowanceRequestReleasedError extends Error {
  constructor(readonly requestId: string) {
    super('deep research request id already released');
    this.name = 'DeepAllowanceRequestReleasedError';
  }
}
