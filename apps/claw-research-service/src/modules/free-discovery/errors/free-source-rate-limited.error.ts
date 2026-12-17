/** A free source answered "too many requests"; that source is set aside for a while, the others go on. */
export class FreeSourceRateLimitedError extends Error {
  constructor(label: string) {
    super(`${label} answered HTTP 429`);
    this.name = 'FreeSourceRateLimitedError';
  }
}
