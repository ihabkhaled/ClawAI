export type CreditDebitLookupInput = {
  userId: string;
  since: Date;
  groups: ReadonlyArray<{ key: string; requestIds: readonly string[] }>;
};

/** A total only: no rate, priced cost, provider or balance leaves with it. */
export type CreditDebitLookupResult = {
  items: Array<{ key: string; debitedMicroUsd: number }>;
};

export type CreditHoldRow = { requestId: string | null; reservationId: string | null };

export type CreditSpendRow = { reservationId: string | null; amountMicroUsd: bigint };
