/** What a caller says about the hold of a reply it was left to settle (ADR-250). */
export enum InternalGenerateSettlementVerdict {
  /** The reply is usable: charge the hold on the usage chat reported. */
  CHARGE = 'CHARGE',
  /** The reply cannot be used: give the hold back and count nothing. */
  RELEASE = 'RELEASE',
}
