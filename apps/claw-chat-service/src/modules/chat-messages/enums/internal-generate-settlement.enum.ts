/** Who settles the credit hold of an internal generate call. Absent: chat, inside generate. */
export enum InternalGenerateSettlement {
  /** chat takes the hold and charges nothing; the caller says CHARGE or RELEASE (ADR-250). */
  CALLER = 'CALLER',
}
