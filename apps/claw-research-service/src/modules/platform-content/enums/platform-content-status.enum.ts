/** The outcome of `POST /internal/platform-content/read`. */
export enum PlatformContentStatus {
  /** A record is returned (live, archived or snippet: see `record.provenance`). */
  OK = 'ok',
  /** A platform adapter matched but nothing could be read, not even an archive or snippet. */
  BLOCKED = 'blocked',
  /** No adapter handles this URL: the caller uses its normal fetch. */
  UNSUPPORTED = 'unsupported',
  /** The admin switch `platformContentEnabled` is off. */
  DISABLED = 'disabled',
}
