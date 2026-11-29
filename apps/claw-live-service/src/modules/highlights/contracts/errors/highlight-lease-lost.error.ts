/**
 * A fenced write found another generation, a tombstone or a job that is no longer writable. The
 * holder must abort its signal and write nothing more.
 */
export class HighlightLeaseLostError extends Error {
  constructor() {
    super('HIGHLIGHT_LEASE_LOST');
    this.name = 'HighlightLeaseLostError';
  }
}
