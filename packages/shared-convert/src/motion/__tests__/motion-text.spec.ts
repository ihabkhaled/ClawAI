import { cleanText, shortenAtWord } from '../motion-text.utility';

describe('shortenAtWord', () => {
  it('leaves short text alone', () => {
    expect(shortenAtWord('hello world', 40)).toEqual({ text: 'hello world', shortened: false });
  });

  it('cuts at a word and stays within the limit', () => {
    const result = shortenAtWord('the quick brown fox jumps over the lazy dog', 20);
    expect(result.shortened).toBe(true);
    expect([...result.text].length).toBeLessThanOrEqual(20);
    expect(result.text.endsWith('…')).toBe(true);
    expect(result.text).not.toMatch(/\s…$/);
  });

  it('cuts text without spaces at a letter', () => {
    const result = shortenAtWord('你好世界你好世界你好世界', 6);
    expect([...result.text]).toHaveLength(6);
  });

  it('does not split an emoji', () => {
    const result = shortenAtWord('😀😀😀😀😀😀😀😀', 4);
    expect([...result.text]).toHaveLength(4);
  });
});

describe('cleanText', () => {
  it('removes control and bidi override characters and trims', () => {
    const result = cleanText('  a\u0000b\u202Ec  \r\n  d ');
    expect(result.text).toBe('abc\nd');
    expect(result.changed).toBe(true);
  });

  it('reports no change for clean text', () => {
    expect(cleanText('clean')).toEqual({ text: 'clean', changed: false });
  });
});
