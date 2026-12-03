/** What the shared incident record said when a notice asked to open it (ADR-268). */
export enum IncidentClaim {
  /** This process holds the record now and must send the mail. */
  CLAIMED = 'claimed',
  /** The mail for this incident already went out. */
  ALREADY_SENT = 'already-sent',
  /** Someone claimed it and has not confirmed yet; look again later. */
  PENDING = 'pending',
  /** Redis did not answer: send anyway, an alert beats a perfect dedupe. */
  UNAVAILABLE = 'unavailable',
}
