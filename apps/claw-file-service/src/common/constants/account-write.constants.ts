// A write that makes a row for a user holds the account lock for its whole transaction, and one row can carry
// a 50 MB file as base64: the client's defaults (20 s for a free connection, 5 s to finish) are far too short.
// `maxWait` is the pool's own setting (PrismaService); `timeout` goes with each transaction.
export const ACCOUNT_WRITE_TRANSACTION_OPTIONS = { maxWait: 30_000, timeout: 120_000 } as const;
