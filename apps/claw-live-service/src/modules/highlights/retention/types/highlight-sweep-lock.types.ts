/**
 * One sweep at a time per key. `acquire` answers the function that gives the lock back, or null when
 * somebody else holds it.
 */
export type HighlightSweepLock = {
  acquire(key: string, ttlMs: number): Promise<(() => Promise<void>) | null>;
};
