/** What writing a fixed charge to the ledger came to. */
export enum HighlightFixedCommitKind {
  /** This holder's ledger row is committed: settle its hold. */
  COMMITTED = 'COMMITTED',
  /** Another holder already charged this key: give this holder's hold back. */
  CHARGED_ELSEWHERE = 'CHARGED_ELSEWHERE',
  /** The lease moved on, or recovery closed the reservation: this holder writes nothing. */
  LEASE_LOST = 'LEASE_LOST',
}
