/**
 * An account's generation jobs go in batches (each job cascades its checkpoints, model answers,
 * drafts and steps, which are large). At most this many batches per event; a job left after the cap
 * fails the event, so the broker delivers it again.
 */
export const GENERATION_PURGE_BATCH = 20;
export const GENERATION_PURGE_MAX_BATCHES = 500;
