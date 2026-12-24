import type {
  ContentSafetyCacheEntry,
  ContentSafetyCacheLimits,
  ContentSafetyVerdict,
} from '../types/content-safety.types';

/**
 * Answered verdicts by request hash, so a retry or a fallback rung of the same request is not judged and paid for
 * twice. Only answers are kept (a silent judge is asked again), and an identical request that is still being judged
 * shares the one call.
 */
export class ContentSafetyCache {
  private readonly answers = new Map<string, ContentSafetyCacheEntry>();
  private readonly inFlight = new Map<string, Promise<ContentSafetyVerdict>>();

  constructor(private readonly now: () => number = Date.now) {}

  get(key: string): ContentSafetyVerdict | undefined {
    const entry = this.answers.get(key);
    if (entry === undefined) return undefined;
    if (entry.expiresAt <= this.now()) {
      this.answers.delete(key);
      return undefined;
    }
    return entry.verdict;
  }

  put(key: string, verdict: ContentSafetyVerdict, limits: ContentSafetyCacheLimits): void {
    // A loop, because an admin may have lowered the cap since the cache filled.
    while (this.answers.size >= limits.maxEntries) {
      const oldest = this.answers.keys().next();
      if (oldest.done === true) break;
      this.answers.delete(oldest.value);
    }
    this.answers.set(key, { verdict, expiresAt: this.now() + limits.ttlMs });
  }

  /** The running call for this key, if any, else starts `start` and shares it. */
  shared(key: string, start: () => Promise<ContentSafetyVerdict>): Promise<ContentSafetyVerdict> {
    const running = this.inFlight.get(key);
    if (running !== undefined) return running;
    const call = start().finally(() => this.inFlight.delete(key));
    this.inFlight.set(key, call);
    return call;
  }
}
