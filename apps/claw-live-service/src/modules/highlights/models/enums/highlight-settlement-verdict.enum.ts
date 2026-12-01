/** What live tells chat to do with the hold of a reply it asked to settle itself (ADR-250). */
export enum HighlightSettlementVerdict {
  /** The reply is usable and recorded: charge the user. */
  CHARGE = 'CHARGE',
  /** The reply cannot be used: give the hold back. */
  RELEASE = 'RELEASE',
}
