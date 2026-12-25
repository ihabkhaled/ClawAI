/** Models read and written per statement, so one query never carries thousands of keys. */
export const MODEL_IMPORT_CHUNK_SIZE = 500; // invariant(provider-limit): PostgreSQL caps the parameters of one statement
/** A catalogue import is all or nothing; this only bounds a stuck one. */
export const MODEL_IMPORT_TRANSACTION_TIMEOUT_MS = 120_000; // invariant(security): a stuck write must not hold its locks for ever
