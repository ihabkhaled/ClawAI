/**
 * A name kept on a row that belongs to the platform (an audit line, a host rule) after the person
 * behind it was deleted: this prefix and a random id made for that deletion.
 */
export const DELETED_ACCOUNT_PLACEHOLDER_PREFIX = 'deleted:';

/** The invocation audit of one account goes in batches of this size, at most this many per event. */
export const INVOCATION_PURGE_BATCH = 1000;
export const INVOCATION_PURGE_MAX_BATCHES = 500;
