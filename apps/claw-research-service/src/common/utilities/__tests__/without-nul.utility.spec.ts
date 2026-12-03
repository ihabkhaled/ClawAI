import { withoutNul, withoutNulDeep } from '../without-nul.utility';

const NUL = String.fromCharCode(0);

describe('withoutNulDeep', () => {
  it('cleans every string and key of a write, however deep', () => {
    const cleaned = withoutNulDeep({
      title: `a${NUL}b`,
      links: [`x${NUL}`],
      bundle: { items: [{ snippet: `${NUL}s`, structured: { [`k${NUL}ey`]: `v${NUL}` } }] },
    });

    expect(cleaned).toEqual({
      title: 'ab',
      links: ['x'],
      bundle: { items: [{ snippet: 's', structured: { key: 'v' } }] },
    });
  });

  it('gives the same object back when there is nothing to remove', () => {
    const data = { a: 'x', when: new Date(), big: 1n, none: null, list: [1, 'y'] };

    expect(withoutNulDeep(data)).toBe(data);
  });

  it('leaves dates, big integers and class instances alone', () => {
    class Sentinel {
      readonly value = `keep${NUL}`;
    }
    const when = new Date();
    const sentinel = new Sentinel();

    const cleaned = withoutNulDeep({ when, sentinel, big: 2n, text: NUL });

    expect(cleaned.when).toBe(when);
    expect(cleaned.sentinel).toBe(sentinel);
    expect(cleaned.big).toBe(2n);
    expect(cleaned.text).toBe('');
  });

  it('keeps null for a missing title', () => {
    expect(withoutNul(null)).toBeNull();
  });
});
