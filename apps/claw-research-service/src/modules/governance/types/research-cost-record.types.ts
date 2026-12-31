/** One grouped row of the cost ledger as the database answers it. */
export type CostGroupRecord = {
  ref: string | null;
  userId: string | null;
  sums: {
    searchCalls: number | null;
    platformCalls: number | null;
    pageFetches: number | null;
    pageExtracts: number | null;
    costMicroUsd: bigint | null;
  };
  lastAt: Date | null;
};

export type CostRefCount = {
  ref: string;
  count: number;
};

/** The same row straight from the grouped SQL. */
export type CostGroupRow = {
  ref: string | null;
  userId: string | null;
  searchCalls: bigint | null;
  platformCalls: bigint | null;
  pageFetches: bigint | null;
  pageExtracts: bigint | null;
  costMicroUsd: bigint | null;
  lastAt: Date | null;
};
