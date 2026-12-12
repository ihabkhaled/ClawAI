/** Rows removed per statement. Keeps one purge from holding a long lock or a huge id list. */
export const ACCOUNT_DELETION_BATCH_SIZE = 500;

/** Safety cap on batches per table per run (500 x 400 = 200,000 rows); the broker retry resumes. */
export const ACCOUNT_DELETION_MAX_BATCHES = 400;
