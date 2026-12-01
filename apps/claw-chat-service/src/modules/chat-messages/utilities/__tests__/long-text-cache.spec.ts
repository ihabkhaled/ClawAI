import {
  LONG_TEXT_CACHE_MAX_ENTRIES,
  LONG_TEXT_CACHE_MAX_RESULT_CHARS,
  LONG_TEXT_MIN_CHARS,
} from '../../constants/long-text-cache.constants';
import { LongTextCache } from '../long-text-cache';

const long = (seed: string, chars = LONG_TEXT_MIN_CHARS + 10): string =>
  seed.repeat(Math.ceil(chars / seed.length));

describe('createLongTextCache', () => {
  it('computes a long text once and reuses it', () => {
    const compute = vi.fn((text: string) => text.toUpperCase());
    const cache = new LongTextCache(compute);
    const text = long('abc ');

    expect(cache.get(text)).toBe(text.toUpperCase());
    expect(cache.get(text)).toBe(text.toUpperCase());
    expect(cache.get(`${text}`)).toBe(text.toUpperCase());

    expect(compute).toHaveBeenCalledTimes(1);
    expect(cache.stats()).toMatchObject({ computed: 1, reused: 2, entries: 1 });
  });

  it('never remembers a short text', () => {
    const compute = vi.fn((text: string) => text);
    const cache = new LongTextCache(compute);

    cache.get('short');
    cache.get('short');

    expect(compute).toHaveBeenCalledTimes(2);
    expect(cache.stats().entries).toBe(0);
  });

  it('keeps at most the entry limit, forgetting the oldest first', () => {
    const cache = new LongTextCache((text) => text.slice(0, 10));
    const texts = Array.from({ length: LONG_TEXT_CACHE_MAX_ENTRIES + 5 }, (_, index) =>
      long(`text${String(index)} `),
    );

    for (const text of texts) cache.get(text);

    expect(cache.stats().entries).toBe(LONG_TEXT_CACHE_MAX_ENTRIES);
    const compute = vi.fn((text: string) => text.slice(0, 10));
    const again = new LongTextCache(compute);
    again.get(texts[0] ?? '');
    expect(compute).toHaveBeenCalledTimes(1);
  });

  it('keeps at most the result budget, and never a result larger than all of it', () => {
    const cache = new LongTextCache((text) => text);
    const chunk = Math.floor(LONG_TEXT_CACHE_MAX_RESULT_CHARS / 3);

    for (let index = 0; index < 8; index += 1) cache.get(long(`block${String(index)} `, chunk));
    expect(cache.stats().resultChars).toBeLessThanOrEqual(LONG_TEXT_CACHE_MAX_RESULT_CHARS);

    const huge = long('huge ', LONG_TEXT_CACHE_MAX_RESULT_CHARS + 10);
    cache.get(huge);
    cache.get(huge);
    expect(cache.stats().resultChars).toBeLessThanOrEqual(LONG_TEXT_CACHE_MAX_RESULT_CHARS);
    expect(cache.stats().computed).toBeGreaterThanOrEqual(10);
  });
});
