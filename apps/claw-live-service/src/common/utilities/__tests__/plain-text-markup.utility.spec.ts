import { MARKUP_PATTERN } from '../plain-text.constants';
import {
  carriesLinkOrMarkup,
  introducesLinksOrMarkup,
  withoutLinksOrMarkup,
} from '../plain-text.utility';

// MARKUP_PATTERN had unbounded repeats, so a pump with no closing character was quadratic: 64 000
// `[` took about 2 s and a megabyte would have blocked the event loop for minutes. The repeats are
// bounded now (lead decision 2026-11-29). These specs pin the time budget (rules/08 item 7), the
// parity with the old pattern for anything shorter than the bounds, and the new boundaries.
const UNBOUNDED = /<\/?[a-z][^>]*>|!?\[[^\]]*\]\([^)]*\)|```/giu;
const BUDGET_MS = 10_000;
const MEGABYTE = 1_048_576;

function matches(pattern: RegExp, text: string): string[] {
  pattern.lastIndex = 0;
  return [...text.matchAll(pattern)].map((match) => `${String(match.index)}:${match[0]}`);
}

/** A small seeded generator, so a failure is reproducible. */
function randomTexts(count: number, maxLength: number): string[] {
  const pieces = ['<', '>', '/', '[', ']', '(', ')', '!', '`', '```', 'a', 'b ', 'é', '\n', ' '];
  let seed = 20_261_129;
  const next = (limit: number): number => {
    seed = (seed * 48_271) % 2_147_483_647;
    return seed % limit;
  };
  return Array.from({ length: count }, () => {
    let text = '';
    const length = next(maxLength);
    while (text.length < length) text += pieces[next(pieces.length)] ?? '';
    return text;
  });
}

describe('MARKUP_PATTERN parity with the unbounded pattern', () => {
  it.each([
    'plain words, 3 < 5 and a > b',
    '<b>bold</b> and <a href="https://example.test/x">link</a>',
    '<br/><img src=x onerror=alert(1)>',
    '[label](https://example.test/a) ![alt](pic.png)',
    '[not a link] (spaced) and [also](  )',
    '```ts\ncode\n```',
    '<a\nmultiline\ntag>',
    'nested [[a](b)](c)',
    'unclosed <a and unclosed [x](',
    '',
  ])('finds the same markup in %j', (text) => {
    expect(matches(MARKUP_PATTERN, text)).toEqual(matches(UNBOUNDED, text));
  });

  it('finds the same markup in 3000 random texts shorter than the bounds', () => {
    for (const text of randomTexts(3000, 120)) {
      expect(matches(MARKUP_PATTERN, text)).toEqual(matches(UNBOUNDED, text));
    }
  });
});

describe('MARKUP_PATTERN boundaries', () => {
  it.each([
    ['tag', (size: number) => `<a${'x'.repeat(size)}>`, 2000],
    ['link text', (size: number) => `[${'x'.repeat(size)}](y)`, 500],
    ['link destination', (size: number) => `[y](${'x'.repeat(size)})`, 2000],
  ])('matches a %s at the bound and leaves a longer one as text', (_name, build, bound) => {
    expect(carriesLinkOrMarkup(build(bound))).toBe(true);
    expect(carriesLinkOrMarkup(build(bound + 1))).toBe(false);
  });

  it('still reports markup a model added next to an over-long one', () => {
    const output = `<a${'x'.repeat(3000)}> <script>`;

    expect(introducesLinksOrMarkup(output, 'nothing')).toBe(true);
    expect(withoutLinksOrMarkup(output)).not.toContain('<script>');
  });
});

describe.each([
  ['open-tag pump', '<a'.repeat(MEGABYTE / 2)],
  ['closing-tag pump', '</a'.repeat(MEGABYTE / 3)],
  ['open-bracket pump', '['.repeat(MEGABYTE)],
  ['image-bracket pump', '!['.repeat(MEGABYTE / 2)],
  ['link-text pump', '[a]('.repeat(MEGABYTE / 4)],
  ['backtick pump', '``'.repeat(MEGABYTE / 2)],
])('one megabyte of an %s', (_name, text) => {
  it('is cleaned within the time budget', () => {
    const started = performance.now();

    withoutLinksOrMarkup(text);

    expect(performance.now() - started).toBeLessThan(BUDGET_MS);
  });
});
