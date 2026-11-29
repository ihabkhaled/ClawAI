/** How one run over an upload session ended. */
export enum HighlightSessionResultKind {
  COMPLETED = 'COMPLETED',
  /** The session is gone and the last chunk was never sent: a new session is safe. */
  EXPIRED = 'EXPIRED',
  /** The last chunk was sent and YouTube's answer is not known. Never retried on its own. */
  OUTCOME_UNKNOWN = 'OUTCOME_UNKNOWN',
  FAILED = 'FAILED',
  /** Google keeps failing for now: keep the session and try later. */
  INTERRUPTED = 'INTERRUPTED',
  /** Shutdown or publishing switched off. */
  STOPPED = 'STOPPED',
  LEASE_LOST = 'LEASE_LOST',
  ASSET_MISSING = 'ASSET_MISSING',
  /** The checks before sending refused; they have already settled the row. */
  REFUSED = 'REFUSED',
}
