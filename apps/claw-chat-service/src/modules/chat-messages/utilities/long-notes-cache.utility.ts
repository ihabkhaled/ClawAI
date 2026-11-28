/**
 * Remembers the notes one model took of one file for one request, so the later calls of the same run (Best-of-N's
 * candidates, a pipeline's stages, a decomposed task's sub-tasks) reuse them instead of reading the file again. The
 * value is a promise, so a second call that arrives while the first is still reading waits for it rather than starting
 * a second reading. Bounded in size and age; a reading that was stopped is forgotten so it never answers a later run.
 */
export class LongNotesCache {
  private readonly entries = new Map<string, { value: Promise<string>; expiresAt: number }>();

  constructor(
    private readonly ttlMs: number,
    private readonly maxEntries: number,
  ) {}

  getOrCreate(key: string, create: () => Promise<string>): Promise<string> {
    const now = Date.now();
    const hit = this.entries.get(key);
    if (hit !== undefined && hit.expiresAt > now) {
      return hit.value;
    }
    this.makeRoom(now);
    const value = create().catch((error: unknown) => {
      this.entries.delete(key);
      throw error;
    });
    this.entries.set(key, { value, expiresAt: now + this.ttlMs });
    return value;
  }

  forget(key: string): void {
    this.entries.delete(key);
  }

  private makeRoom(now: number): void {
    for (const [key, entry] of this.entries) {
      if (entry.expiresAt <= now) {
        this.entries.delete(key);
      }
    }
    while (this.entries.size >= this.maxEntries) {
      const oldest = this.entries.keys().next();
      if (oldest.done === true) {
        return;
      }
      this.entries.delete(oldest.value);
    }
  }
}
