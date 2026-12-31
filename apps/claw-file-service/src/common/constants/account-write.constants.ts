// A write that makes a row for a user holds the account lock for its whole transaction, and one row can carry
// a 50 MB file as base64: the client's default (5 s to finish) is far too short. A transaction takes only
// `timeout` (and `isolationLevel`) and rejects any other key.
export const ACCOUNT_WRITE_TRANSACTION_OPTIONS = { timeout: 120_000 } as const;
