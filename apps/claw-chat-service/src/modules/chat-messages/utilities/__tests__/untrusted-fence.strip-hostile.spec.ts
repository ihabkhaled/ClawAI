import { UNTRUSTED_HOSTILE_CODE_POINT_RANGES } from '../../constants/untrusted-fence.constants';
import { stripHostileCodePoints } from '../untrusted-fence.utility';

/** The loop the regex replaced: the reference every result is compared with. */
function stripByLoop(text: string): string {
  let kept = '';
  for (const character of text) {
    const codePoint = character.codePointAt(0) ?? 0;
    if (
      !UNTRUSTED_HOSTILE_CODE_POINT_RANGES.some(
        ([from, to]) => codePoint >= from && codePoint <= to,
      )
    )
      kept += character;
  }
  return kept;
}

describe('stripHostileCodePoints', () => {
  it('removes exactly the listed ranges: every code point at and around each edge', () => {
    const edges = UNTRUSTED_HOSTILE_CODE_POINT_RANGES.flatMap(([from, to]) => [
      from - 1,
      from,
      to,
      to + 1,
    ]).filter((codePoint) => codePoint >= 0);
    for (const codePoint of edges) {
      const text = `a${String.fromCodePoint(codePoint)}b`;
      expect(stripHostileCodePoints(text)).toBe(stripByLoop(text));
    }
  });

  it('agrees with the loop on every BMP code point and on astral characters', () => {
    const all = Array.from({ length: 0x10000 }, (_, code) =>
      code >= 0xd800 && code <= 0xdfff ? '' : String.fromCodePoint(code),
    ).join('');
    const astral = `${String.fromCodePoint(0x1f600, 0x1d4b3, 0x20000)} and text`;

    expect(stripHostileCodePoints(all)).toBe(stripByLoop(all));
    expect(stripHostileCodePoints(astral)).toBe(astral);
  });

  it('keeps tab, newline and carriage return', () => {
    expect(stripHostileCodePoints('a\tb\nc\rd\u0000e\u200bf')).toBe('a\tb\nc\rdef');
  });

  it('handles a megabyte quickly, with and without hostile characters', () => {
    const clean = 'alpha beta gamma delta '.repeat(50_000);
    const dirty = `${clean}\u200b`.repeat(2);
    const started = Date.now();

    expect(stripHostileCodePoints(clean)).toBe(clean);
    expect(stripHostileCodePoints(dirty)).toBe(clean.repeat(2));

    expect(Date.now() - started).toBeLessThan(5_000);
  });
});
