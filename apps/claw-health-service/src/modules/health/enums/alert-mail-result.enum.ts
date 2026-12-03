/** What happened to one operator mail (ADR-268). A failed send throws instead. */
export enum AlertMailResult {
  SENT = 'sent',
  /** Mail is switched off or incomplete on this host. */
  UNCONFIGURED = 'unconfigured',
}
