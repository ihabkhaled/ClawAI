export type PurgeOutcome = {
  removed: number;
  /** True when the batch cap was reached with rows possibly left; the handler must fail and retry. */
  exhausted: boolean;
};

/** What is deleted outright: no law or accounting rule asks for it. */
export type NonLedgerPurgeCounts = {
  checkoutSessions: PurgeOutcome;
  prorationQuotes: PurgeOutcome;
  idempotencyRecords: PurgeOutcome;
  paymentMethods: PurgeOutcome;
  outboxEvents: PurgeOutcome;
};

/** What is kept but stripped of the person: the rows rewritten, per table. */
export type LedgerAnonymisationCounts = {
  invoices: number;
  invoiceDeliveriesDeleted: number;
  transactions: number;
  refunds: number;
  refundsRequestedByUser: number;
  subscriptions: number;
  subscriptionsEnded: number;
  billingCustomers: number;
};

export type GatewayCancelCounts = {
  cancelled: number;
  failed: number;
  /** Live subscriptions with no provider call to make (Paymob renews from our own scheduler). */
  skipped: number;
};
