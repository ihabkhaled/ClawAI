/** Thrown inside a run when this worker's lease is gone: the run ends and writes nothing more. */
export class LeaseLostError extends Error {
  constructor() {
    super('video project lease lost');
    this.name = 'LeaseLostError';
  }
}
