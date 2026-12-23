/** What the slots of one chat turn say about the refund of its file try (ADR-319). */
export enum FileTurnVerdict {
  REFUND = 'REFUND',
  NOT_OWED = 'NOT_OWED',
  PENDING = 'PENDING',
}
