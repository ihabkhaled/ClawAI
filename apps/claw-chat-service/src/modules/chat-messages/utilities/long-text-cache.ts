/**
 * A small, bounded memory of what was computed from a LONG text (a file, a memory, a crawled page), keyed by the text
 * itself. The query vetting (ADR-244) reads every source of a turn several times per query and again for each later
 * query of the same answer; folding a megabyte each time cost about 250 ms a query. A text below
 * `LONG_TEXT_MIN_CHARS` is computed directly: remembering it would only crowd out the big ones.
 *
 * Bounded twice: at most `LONG_TEXT_CACHE_MAX_ENTRIES` texts and `LONG_TEXT_CACHE_MAX_RESULT_CHARS` characters of
 * results; the oldest go first, and a result larger than the whole budget is never kept.
 */
import {
  LONG_TEXT_CACHE_MAX_ENTRIES,
  LONG_TEXT_CACHE_MAX_RESULT_CHARS,
  LONG_TEXT_MIN_CHARS,
} from '../constants/long-text-cache.constants';
import type { LongTextCacheStats } from '../types/long-text-cache.types';

export class LongTextCache {
  private readonly remembered = new Map<string, string>();
  private resultChars = 0;
  private computed = 0;
  private reused = 0;

  constructor(private readonly compute: (text: string) => string) {}

  /** The result for `text`, computed once while it stays remembered. */
  get(text: string): string {
    if (text.length < LONG_TEXT_MIN_CHARS) {
      return this.compute(text);
    }
    const known = this.remembered.get(text);
    if (known !== undefined) {
      this.reused += 1;
      return known;
    }
    this.computed += 1;
    const result = this.compute(text);
    if (result.length <= LONG_TEXT_CACHE_MAX_RESULT_CHARS) {
      this.remembered.set(text, result);
      this.resultChars += result.length;
      this.forgetTheOldest();
    }
    return result;
  }

  stats(): LongTextCacheStats {
    return {
      computed: this.computed,
      reused: this.reused,
      entries: this.remembered.size,
      resultChars: this.resultChars,
    };
  }

  private forgetTheOldest(): void {
    for (const [text, result] of this.remembered) {
      if (
        this.remembered.size <= LONG_TEXT_CACHE_MAX_ENTRIES &&
        this.resultChars <= LONG_TEXT_CACHE_MAX_RESULT_CHARS
      ) {
        return;
      }
      this.remembered.delete(text);
      this.resultChars -= result.length;
    }
  }
}
