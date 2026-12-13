/** The answer of the admin "Test" button of the paid YouTube fetch service (ADR-302). */
export enum HighlightSourceFetchTestStatus {
  /** The key works; plan and credit are shown. */
  OK = 'OK',
  /** No key is stored, or ENCRYPTION_KEY is missing so it cannot be opened. */
  NO_TOKEN = 'NO_TOKEN',
  /** The service refused the key. */
  REJECTED = 'REJECTED',
  /** The service did not answer in time or answered with an error. */
  UNREACHABLE = 'UNREACHABLE',
}
