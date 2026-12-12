/**
 * An account deletion works in bounded batches, never one statement over everything. A batch is this
 * many rows (publications: their comments, revisions and translations go with them, so fewer); the
 * most batches one step may run in one event. A step still not empty after the cap makes the event fail,
 * so the broker delivers it again (the same event also arrives at +1 h and +24 h).
 */
export const DELETION_BATCH_SIZE = 200;
export const DELETION_PUBLICATION_BATCH_SIZE = 25;
export const DELETION_MAX_BATCHES = 500;
