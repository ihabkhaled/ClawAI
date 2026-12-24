/** What writing a scheduled request did. */
export enum HighlightSpacedWrite {
  CREATED = 'CREATED',
  /** This Idempotency-Key, or a rendition of it, is already stored: read who won. */
  DUPLICATE = 'DUPLICATE',
  TIME_TAKEN = 'TIME_TAKEN',
}
