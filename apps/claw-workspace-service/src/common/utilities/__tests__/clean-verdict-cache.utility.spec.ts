import { CleanVerdictCache } from '../clean-verdict-cache.utility';

describe('CleanVerdictCache', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('knows only keys it was told were clean', () => {
    const cache = new CleanVerdictCache(10, 1000);
    const key = cache.keyOf(Buffer.from('a'), 'a.pdf', 'application/pdf');

    expect(cache.isKnownClean(key)).toBe(false);
    cache.remember(key);

    expect(cache.isKnownClean(key)).toBe(true);
  });

  it('keys on bytes, name and type together and keeps only a hash', () => {
    const cache = new CleanVerdictCache(10, 1000);
    const base = cache.keyOf(Buffer.from('a'), 'a.pdf', 'application/pdf');

    expect(base).toMatch(/^[0-9a-f]{64}$/);
    expect(cache.keyOf(Buffer.from('a'), 'a.pdf', 'application/pdf')).toBe(base);
    expect(cache.keyOf(Buffer.from('b'), 'a.pdf', 'application/pdf')).not.toBe(base);
    expect(cache.keyOf(Buffer.from('a'), 'b.pdf', 'application/pdf')).not.toBe(base);
    expect(cache.keyOf(Buffer.from('a'), 'a.pdf', 'text/plain')).not.toBe(base);
    expect(cache.keyOf(Buffer.from('a'), 'a.pdfapplication/pdf', '')).not.toBe(base);
  });

  it('forgets after the time to live', () => {
    vi.useFakeTimers();
    const cache = new CleanVerdictCache(10, 1000);
    const key = cache.keyOf(Buffer.from('a'));
    cache.remember(key);

    vi.advanceTimersByTime(999);
    expect(cache.isKnownClean(key)).toBe(true);
    vi.advanceTimersByTime(2);
    expect(cache.isKnownClean(key)).toBe(false);
  });

  it('never holds more than its bound and drops the least recently used first', () => {
    const cache = new CleanVerdictCache(2, 1000);
    const [a, b, c] = ['a', 'b', 'c'].map((text) => cache.keyOf(Buffer.from(text)));
    cache.remember(a!);
    cache.remember(b!);
    expect(cache.isKnownClean(a!)).toBe(true);
    cache.remember(c!);

    expect(cache.size).toBe(2);
    expect(cache.isKnownClean(b!)).toBe(false);
    expect(cache.isKnownClean(a!)).toBe(true);
    expect(cache.isKnownClean(c!)).toBe(true);
  });

  it('can be cleared', () => {
    const cache = new CleanVerdictCache(2, 1000);
    const key = cache.keyOf(Buffer.from('a'));
    cache.remember(key);
    cache.clear();

    expect(cache.isKnownClean(key)).toBe(false);
  });
});
