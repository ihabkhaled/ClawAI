import { createHash } from 'node:crypto';

/**
 * A small in-memory memory of uploads file-service has already judged CLEAN, so a draft that is saved, edited
 * and re-saved is not scanned again within a few minutes. The key is a SHA-256 over the bytes AND the name and
 * type they were judged under (the verdict depends on all three); nothing but the hash is kept. Only CLEAN is
 * remembered: a refusal or an outage never is, so the next attempt asks again. Bounded (least recently used
 * out first) and short-lived.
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

  keyOf(content: Buffer, ...labels: string[]): string {
    const hash = createHash('sha256');
    for (const label of labels) {
      hash.update(`${String(label.length)}:`);
      hash.update(label);
    }
    return hash.update(content).digest('hex');
  }

  isKnownClean(key: string): boolean {
    const expiresAt = this.entries.get(key);
    if (expiresAt === undefined) return false;
    this.entries.delete(key);
    if (expiresAt <= Date.now()) return false;
    this.entries.set(key, expiresAt);
    return true;
  }

  remember(key: string): void {
    this.entries.delete(key);
    this.entries.set(key, Date.now() + this.ttlMs);
    while (this.entries.size > this.maxEntries) {
      const oldest = this.entries.keys().next().value;
      if (oldest === undefined) return;
      this.entries.delete(oldest);
    }
  }

  clear(): void {
    this.entries.clear();
  }
}
