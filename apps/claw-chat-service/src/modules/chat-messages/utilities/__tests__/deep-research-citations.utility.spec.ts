import { cleanCitations } from '../deep-research-citations.utility';

describe('cleanCitations', () => {
  const known = new Set([1, 2, 3]);

  it('keeps the numbers of collected sources and reports which were cited', () => {
    const result = cleanCitations('A claim [1]. Another [2][3].', known);
    expect(result.text).toBe('A claim [1]. Another [2][3].');
    expect(result.cited).toEqual([1, 2, 3]);
    expect(result.removed).toBe(0);
  });

  it('removes a number that was never collected, and tidies the gap', () => {
    const result = cleanCitations('Made up [9] . Real [2].', known);
    expect(result.text).toBe('Made up. Real [2].');
    expect(result.removed).toBe(1);
    expect(result.cited).toEqual([2]);
  });

  it('splits a grouped citation and keeps only the known members', () => {
    const result = cleanCitations('Both [1, 7].', known);
    expect(result.text).toBe('Both [1].');
    expect(result.removed).toBe(1);
  });

  it('leaves ordinary brackets and link syntax alone', () => {
    const text = 'See [the docs](https://example.test/a) and [link text] and a[0] index.';
    expect(cleanCitations(text, known).text).toBe(text.replace('a[0]', 'a'));
  });
});
