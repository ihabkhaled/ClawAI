/** What is true before the work of a fixed-price unit that is charged in two steps. */
export enum HighlightSplitOpenKind {
  /** Held (or free): do the work, then commit or abort. */
  OPEN = 'OPEN',
  /** The key is already in the ledger: do the work, charge nothing, no second step. */
  CHARGED = 'CHARGED',
  /** Nothing was held; the work must not run. */
  PAUSED = 'PAUSED',
}
