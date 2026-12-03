import type { HighlightClamdFailure } from '../constants/highlight-upload-check.constants';

/**
 * The scanner gave no verdict. It carries the category only: a socket error's own message holds the
 * container's address and clamd's reply can hold a signature name, so neither is ever kept.
 */
export class HighlightClamdError extends Error {
  constructor(readonly failure: HighlightClamdFailure) {
    super(`clamd: ${failure}`);
    this.name = 'HighlightClamdError';
  }
}
