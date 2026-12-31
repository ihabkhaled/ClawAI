import { describe, expect, it } from 'vitest';

import {
  MARKDOWN_BULLET_MARKER,
  MARKDOWN_IMAGE_SHAPE,
  MARKDOWN_LINK_LOOSE_SHAPE,
  MARKDOWN_LINK_NO_SPACE_SHAPE,
  MARKDOWN_LINK_SHAPE,
  MARKDOWN_QUOTE_MARKER,
} from '@/constants/markdown-scan.constants';
import { markdownToPlainText as answerToPlainText } from '@/utilities/answer-export.utility';
import { replaceLineMarkers } from '@/utilities/markdown-line-marker.utility';
import { replaceMarkdownLinks } from '@/utilities/markdown-link-scan.utility';
import { markdownToPlainText as threadToPlainText } from '@/utilities/thread-document-export.utility';

import { SPACE_TOKENS, generateTexts, timeOf } from './linear-text-fixtures';

// 2026-11-29 slow-regex work. The patterns below are the ones the scanners replaced; they stay in this
// test only, to prove the new code returns the same text on thousands of small generated inputs.
const OLD_IMAGE = /!\[([^\]]*)\]\([^)]*\)/gu;
const OLD_LINK = /\[([^\]]+)\]\(([^)]+)\)/gu;
const OLD_LINK_NO_SPACE = /\[([^\]]+)\]\(([^)\s]+)\)/gu;
const OLD_LINK_LOOSE = /\[([^\]]*)\]\([^)]*\)/gu;
const OLD_BULLET = /^\s*[-*+]\s+/gmu;
const OLD_BULLET_GROUP = /^\s*([-*+])\s+/gmu;
const OLD_QUOTE = /^\s*>\s?/gmu;

/**
 * The answer export before 2026-11-29, without its code and emphasis rules: those changed on
 * purpose (2026-12-31, code is kept as written), so the comparison uses inputs without their marks.
 */
function oldAnswerToPlainText(markdown: string): string {
  const withoutSeparators = markdown
    .split('\n')
    .filter((line) => !(line.includes('---') && /^[\s|:-]+$/u.test(line)))
    .join('\n');
  return withoutSeparators
    .replaceAll(OLD_IMAGE, '$1')
    .replaceAll(OLD_LINK, '$1 ($2)')
    .replaceAll(/^#{1,6}\s+/gmu, '')
    .replaceAll(OLD_BULLET, '• ')
    .replaceAll(OLD_QUOTE, '')
    .replaceAll(/\s*\|\s*/gu, '  ')
    .replaceAll(/\n{3,}/gu, '\n\n')
    .trim();
}

/** The Thread plain-text export before 2026-11-29, step for step. */
function oldThreadToPlainText(markdown: string): string {
  return markdown
    .replaceAll(/\r\n?/gu, '\n')
    .replaceAll(/^```.*$/gmu, '')
    .replaceAll(/^#{1,6}\s+/gmu, '')
    .replaceAll(OLD_QUOTE, '')
    .replaceAll(OLD_BULLET_GROUP, '- ')
    .replaceAll(/\*\*([^*]+)\*\*/gu, '$1')
    .replaceAll(/(^|[^*])\*([^*\s][^*]*)\*/gu, '$1$2')
    .replaceAll(/`([^`]+)`/gu, '$1')
    .replaceAll(OLD_LINK_NO_SPACE, '$1 ($2)')
    .replaceAll(/\n{3,}/gu, '\n\n')
    .trim();
}

const LINK_TOKENS = ['[', ']', '(', ')', '![', '](', 'a', 'bc', '!', ' ', '\n', '\t', 'x)'];
const LINE_TOKENS = [...SPACE_TOKENS, '-', '*', '+', '>', 'a', 'b ', '--', '>>'];
const MARKDOWN_TOKENS = [
  ...SPACE_TOKENS,
  '# ',
  '## ',
  '- ',
  '* ',
  '> ',
  '|',
  ' | ',
  '---',
  '**',
  '__',
  '*',
  '_',
  '`',
  '```js\n',
  '[',
  ']',
  '(',
  ')',
  '![',
  'word',
  'x',
];

describe('replaceMarkdownLinks returns what the replaced regexes returned', () => {
  const inputs = generateTexts(LINK_TOKENS, 6_000, 14, 3);

  it.each([
    ['image', OLD_IMAGE, MARKDOWN_IMAGE_SHAPE],
    ['link', OLD_LINK, MARKDOWN_LINK_SHAPE],
    ['link without spaces in the address', OLD_LINK_NO_SPACE, MARKDOWN_LINK_NO_SPACE_SHAPE],
    ['loose link', OLD_LINK_LOOSE, MARKDOWN_LINK_LOOSE_SHAPE],
  ] as const)('%s', (_name, pattern, shape) => {
    for (const text of inputs) {
      const expected = text.replaceAll(pattern, (_match, label: string, url?: string) =>
        typeof url === 'string' ? `<${label}|${url}>` : `<${label}>`,
      );
      const actual = replaceMarkdownLinks(text, shape, (label, url) =>
        shape === MARKDOWN_IMAGE_SHAPE || shape === MARKDOWN_LINK_LOOSE_SHAPE
          ? `<${label}>`
          : `<${label}|${url}>`,
      );
      expect(actual).toBe(expected);
    }
  });

  it('keeps hand-picked cases', () => {
    const render = (label: string, url: string): string => `${label} (${url})`;
    expect(
      replaceMarkdownLinks('see [docs](https://x.test/a) now', MARKDOWN_LINK_SHAPE, render),
    ).toBe('see docs (https://x.test/a) now');
    expect(replaceMarkdownLinks('[a[b](c)', MARKDOWN_LINK_SHAPE, render)).toBe('a[b (c)');
    expect(replaceMarkdownLinks('[a](b c)', MARKDOWN_LINK_NO_SPACE_SHAPE, render)).toBe('[a](b c)');
  });
});

describe('replaceLineMarkers returns what the replaced line regexes returned', () => {
  const inputs = generateTexts(LINE_TOKENS, 6_000, 12, 5);

  it('bullets', () => {
    for (const text of inputs) {
      expect(replaceLineMarkers(text, MARKDOWN_BULLET_MARKER, '• ')).toBe(
        text.replaceAll(OLD_BULLET, '• '),
      );
    }
  });

  it('quotes', () => {
    for (const text of inputs) {
      expect(replaceLineMarkers(text, MARKDOWN_QUOTE_MARKER, '')).toBe(
        text.replaceAll(OLD_QUOTE, ''),
      );
    }
  });
});

describe('the plain-text exports are unchanged', () => {
  const inputs = generateTexts(MARKDOWN_TOKENS, 5_000, 16, 9);
  const withoutCodeAndEmphasis = generateTexts(
    MARKDOWN_TOKENS.filter((token) => !/[*_`]/u.test(token)),
    5_000,
    16,
    9,
  );

  it('answer export', () => {
    for (const text of withoutCodeAndEmphasis) {
      expect(answerToPlainText(text)).toBe(oldAnswerToPlainText(text));
    }
  });

  it('Thread export', () => {
    for (const text of inputs) {
      expect(threadToPlainText(text)).toBe(oldThreadToPlainText(text));
    }
  });
});

describe('hostile input finishes in time', () => {
  // Measured before the change at 200,000 characters (2026-11-29): links 10-20 s, images 5-9 s,
  // bullets and quotes 15-23 s, pipes 12-18 s (two runs, different machine load). None of these texts ends with the closing character.
  const SIZE = 200_000;
  const hostile = [
    ['a run of [', '['.repeat(SIZE)],
    ['repeated [a](', '[a]('.repeat(SIZE / 4)],
    ['a run of ![', '!['.repeat(SIZE / 2)],
    ['a run of newlines', `${'\n'.repeat(SIZE)}x`],
    ['a run of spaces before no pipe', `${' '.repeat(SIZE)}x`],
  ] as const;

  it.each(hostile)('answer export: %s under 500 ms', (_name, text) => {
    expect(timeOf(() => answerToPlainText(text))).toBeLessThan(500);
  });

  it.each(hostile)('Thread export: %s under 500 ms', (_name, text) => {
    expect(timeOf(() => threadToPlainText(text))).toBeLessThan(500);
  });
});
