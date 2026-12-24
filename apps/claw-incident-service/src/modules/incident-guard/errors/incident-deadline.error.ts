/** A store did not answer in time. Always a refusal. */
export class IncidentDeadlineError extends Error {
  constructor() {
    super('store did not answer in time');
    this.name = 'IncidentDeadlineError';
  }
}
