/**
 * A model sync saves a whole provider list in one transaction, one statement per model. Prisma's
 * default of 5 s was not enough for a list of 1500 models on a busy database.
 */
export const CONNECTOR_TRANSACTION_TIMEOUT_MS = 60_000; // invariant(security): a stuck write must not hold its locks for ever
