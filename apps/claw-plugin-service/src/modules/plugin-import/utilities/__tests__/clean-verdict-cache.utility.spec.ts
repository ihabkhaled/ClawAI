import { CleanVerdictCache } from '../clean-verdict-cache.utility';

describe('CleanVerdictCache', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('knows only bytes it was told were clean', () => {
    const cache = new CleanVerdictCache(10, 1000);

    expect(cache.isKnownClean(Buffer.from('a'))).toBe(false);
    cache.remember(Buffer.from('a'));

    expect(cache.isKnownClean(Buffer.from('a'))).toBe(true);
    expect(cache.isKnownClean(Buffer.from('b'))).toBe(false);
  });

  it('forgets after the time to live', () => {
    vi.useFakeTimers();
    const cache = new CleanVerdictCache(10, 1000);
    cache.remember(Buffer.from('a'));

    vi.advanceTimersByTime(999);
    expect(cache.isKnownClean(Buffer.from('a'))).toBe(true);
    vi.advanceTimersByTime(2);
    expect(cache.isKnownClean(Buffer.from('a'))).toBe(false);
  });

  it('never holds more than its bound and drops the least recently used first', () => {
    const cache = new CleanVerdictCache(2, 1000);
    cache.remember(Buffer.from('a'));
    cache.remember(Buffer.from('b'));
    expect(cache.isKnownClean(Buffer.from('a'))).toBe(true);
    cache.remember(Buffer.from('c'));

    expect(cache.size).toBe(2);
    expect(cache.isKnownClean(Buffer.from('b'))).toBe(false);
    expect(cache.isKnownClean(Buffer.from('a'))).toBe(true);
    expect(cache.isKnownClean(Buffer.from('c'))).toBe(true);
  });

  it('keys on a hash of the bytes: the stored key is not the content and is the same for equal bytes', () => {
    const cache = new CleanVerdictCache(10, 1000);

    expect(cache.keyOf(Buffer.from('same'))).toMatch(/^[0-9a-f]{64}$/);
    expect(cache.keyOf(Buffer.from('same'))).toBe(cache.keyOf(Buffer.from('same')));
  });
});
