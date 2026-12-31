/** What a price line pays for: the job itself, or one option the user added. */
export enum DeepResearchPriceLineKind {
  BASE = 'BASE',
  OPTION = 'OPTION',
}

/** Who ended the job, reduced to what the price depends on. */
export enum DeepResearchJobEnd {
  /** A report was delivered, also after "finish now" or at the budget. */
  DELIVERED = 'DELIVERED',
  /** The owner stopped it: priced like a delivered report. A cancel is never compensated. */
  CANCELLED_BY_OWNER = 'CANCELLED_BY_OWNER',
  /** No report, or the platform stopped it: everything returns. */
  OUR_FAULT = 'OUR_FAULT',
}

export enum DeepResearchLineOutcome {
  NOT_RUN = 'NOT_RUN',
  /** Pays what it used; the rest returns. */
  PART_USED = 'PART_USED',
  /** Pays its whole price: past the full-price line, or it used all of it. */
  FULL_PRICE = 'FULL_PRICE',
  /** Pays nothing because the end was our fault. */
  RETURNED = 'RETURNED',
}

/** How the money of a job under the wallet rule ended, as stored on its row (`settle_reason`). */
export enum DeepResearchSettleReason {
  DELIVERED = 'DELIVERED',
  CANCELLED_BY_OWNER = 'CANCELLED_BY_OWNER',
  /** A report was delivered, but too little of the planned work got an answer: everything returns. */
  LOW_COVERAGE = 'LOW_COVERAGE',
}
