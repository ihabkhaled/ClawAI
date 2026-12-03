import { createHash } from 'node:crypto';

/**
 * A small in-memory memory of bytes file-service has already judged CLEAN, so a repository that repeats a
 * file, or a preview that is retried, is not scanned again within a few minutes. It holds only a SHA-256 of
 * the bytes (never the content, never a name) and only CLEAN: a refusal or an outage is never remembered, so
 * the next attempt asks again. Bounded (least recently used out first) and short-lived.
 */
export class CleanVerdictCache {
  private readonly entries = new Map<string, number>();

  constructor(
    private readonly maxEntries: number,
    private readonly ttlMs: number,
  ) {}

  get size(): number {
    return this.entries.size;
  }

  keyOf(content: Buffer): string {
    return createHash('sha256').update(content).digest('hex');
  }

  isKnownClean(content: Buffer): boolean {
    const key = this.keyOf(content);
    const expiresAt = this.entries.get(key);
    if (expiresAt === undefined) return false;
    this.entries.delete(key);
    if (expiresAt <= Date.now()) return false;
    this.entries.set(key, expiresAt);
    return true;
  }

  remember(content: Buffer): void {
    const key = this.keyOf(content);
    this.entries.delete(key);
    this.entries.set(key, Date.now() + this.ttlMs);
    while (this.entries.size > this.maxEntries) {
      const oldest = this.entries.keys().next().value;
      if (oldest === undefined) return;
      this.entries.delete(oldest);
    }
  }
}
