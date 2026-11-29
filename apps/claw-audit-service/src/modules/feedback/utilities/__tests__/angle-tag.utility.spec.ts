import { replaceAngleTags } from '../angle-tag.utility';
import { elapsedMs } from './text-samples.helper';

// Expected values are what the replaced global "<, any run of non->, >" pattern produced with a
// " " replacement (recorded 2026-11-29). They are written out rather than computed, so this file
// holds no tag-matching pattern.
const RECORDED: readonly (readonly [string, string])[] = [
  ['', ''],
  ['plain text', 'plain text'],
  ['<p>Hello <b>World</b></p>', ' Hello  World  '],
  ['<>', ' '],
  ['a<>b', 'a b'],
  ['<<>>', ' >'],
  ['<<a>>', ' >'],
  ['a<b', 'a<b'],
  ['a>b<c>d', 'a>b d'],
  ['<a<b>c>', ' c>'],
  ['< >', ' '],
  ['<\n>', ' '],
  ['x<y>z<', 'x z<'],
  ['<<<', '<<<'],
  ['>>>', '>>>'],
  ['<a href="x>y">link</a>', ' y">link '],
  ['1 < 2 and 3 > 2', '1   2'],
  ['<!-- note -->kept', ' kept'],
  ['<>a<>', ' a '],
  ['<a><>', '  '],
];

describe('replaceAngleTags', () => {
  it.each(RECORDED)('turns %j into %j, as the replaced pattern did', (input, expected) => {
    expect(replaceAngleTags(input, ' ')).toBe(expected);
  });

  // The replaced pattern took 14.6 seconds on 200,000 "<" (measured 2026-11-29).
  it.each([
    ['<', '<'.repeat(200_000)],
    ['<a', '<a'.repeat(100_000)],
    ['tags then an open <', `${'<b>x</b>'.repeat(20_000)}${'<'.repeat(40_000)}`],
  ])('replaces 200,000 characters of %s in under 500 ms', (_name, input) => {
    expect(elapsedMs((text) => replaceAngleTags(text, ' '), input)).toBeLessThan(500);
  });
});
