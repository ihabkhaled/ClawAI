import { KeyedQueue } from './keyed-queue.utility';

/**
 * One password attempt (or packing) per owner and archive at a time, shared by the password dialog
 * and the chat request, so two of them never extract the same archive side by side. Keyed by owner
 * too: another user's guesses at an id never queue ahead of the owner. One replica.
 */
export const archiveUnlockQueue = new KeyedQueue();
