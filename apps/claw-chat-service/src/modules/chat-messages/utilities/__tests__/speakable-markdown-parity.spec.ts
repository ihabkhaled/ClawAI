import { describe, expect, it } from 'vitest';

import {
  disagreements,
  generateTexts,
  repeatTo,
  timeOnce,
} from '../../__tests__/helpers/generated-text.helper';
import { replaceFencedCodeBlocks } from '../speakable-code-blocks.utility';
import {
  pipesToCommas,
  replaceHtmlTags,
  stripCitationMarkers,
  stripFootnoteRefs,
} from '../speakable-inline-markers.utility';
import {
  stripListMarkers,
  stripTableSeparators,
  stripThematicBreaks,
  unwrapTableRows,
} from '../speakable-line-markers.utility';
import {
  shortenBareUrls,
  stripImageLinks,
  stripLinks,
  unwrapAutolinks,
} from '../speakable-links.utility';
import { prepareSpeakableText, toSpeakableText } from '../speakable-text.utility';

// 2026-11-29 ReDoS fix. Every speech-cleaning step that a backtracking engine
// could make quadratic is now a linear pass. These specs hold each pass to the
// exact output of the pattern it replaced (run here on small generated inputs,
// where the old pattern is still fast), then time the pass on 200,000
// characters built to be the old pattern's worst case.

/*
 * The replaced patterns, verbatim. The table-separator and horizontal-rule
 * patterns are rebuilt from string parts: the lint rule that bans them from
 * source (nested quantifiers) would otherwise flag the reference copy. The tag
 * pattern is not reproduced at all (code scanning flags any tag-shaped
 * pattern); `replaceHtmlTags` is pinned with fixed cases below instead.
 */
const LEGACY_TABLE_SEPARATOR = new RegExp(
  '^[ \\t]*\\|?[ \\t]*:?-{3,}:?[ \\t]*' +
    '(?:\\|[ \\t]*:?-{3,}:?[ \\t]*)*' +
    '\\|?[ \\t]*(?:\\n|$)',
  'gm',
);
const LEGACY_THEMATIC_BREAK = new RegExp('^[ \\t]*' + '(?:[-*_][ \\t]*){3,}$', 'gm');

const legacy = {
  fencedCode: (text: string): string =>
    text.replaceAll(/^(```|~~~)[^\n]*\n[\s\S]*?(?:^\1[^\n]*$|(?![\s\S]))/gm, '\n\n'),
  imageLinks: (text: string): string => text.replaceAll(/!\[([^\]]*)\]\([^)]*\)/g, '$1'),
  links: (text: string): string => text.replaceAll(/\[([^\]]+)\]\([^)]*\)/g, '$1'),
  autolinks: (text: string): string => text.replaceAll(/<(https?:\/\/[^>\s]+)>/g, '$1'),
  bareUrls: (text: string): string =>
    text.replaceAll(/https?:\/\/([^\s/?#)\]>]+)[^\s)\]>]*?([.,;:!?]*)(?=\s|$|[)\]>])/g, '$1$2'),
  footnotes: (text: string): string => text.replaceAll(/\s*\[\^[^\]]+\]/g, ''),
  citations: (text: string): string => text.replaceAll(/\s*\[\d{1,3}\]/g, ''),
  listMarkers: (text: string): string => text.replaceAll(/^\s*(?:[-*+]|\d{1,3}[.)])\s+/gm, ''),
  tableSeparators: (text: string): string => text.replaceAll(LEGACY_TABLE_SEPARATOR, ''),
  thematicBreaks: (text: string): string => text.replaceAll(LEGACY_THEMATIC_BREAK, ''),
  tableRows: (text: string): string => text.replaceAll(/^[ \t]*\|(.*?)\|?[ \t]*$/gm, '$1'),
  pipes: (text: string): string => text.replaceAll(/[ \t]*\|[ \t]*/g, ', '),
};

/** The whole pre-fix cleaner, with the verified new tag step in place of the unprintable old one. */
function legacyToSpeakableText(markdown: string): string {
  const withoutCode = markdown
    .replaceAll(/\r\n?/g, '\n')
    .replaceAll(/^(```|~~~)[^\n]*\n[\s\S]*?(?:^\1[^\n]*$|(?![\s\S]))/gm, '\n\n')
    .replaceAll(/^(?: {4}|\t)[^\n]*$/gm, '');
  const withoutLinks = replaceHtmlTags(
    legacy.citations(
      legacy.footnotes(
        legacy.bareUrls(legacy.autolinks(legacy.links(legacy.imageLinks(withoutCode)))),
      ),
    ),
  );
  const withoutMarkers = legacy
    .pipes(
      legacy.tableRows(
        legacy.thematicBreaks(
          legacy.tableSeparators(
            legacy.listMarkers(
              withoutLinks.replaceAll(/^\s{0,3}#{1,6}\s+/gm, '').replaceAll(/^\s{0,3}>\s?/gm, ''),
            ),
          ),
        ),
      ),
    )
    .replaceAll(/`([^`]*)`/g, '$1')
    .replaceAll(/(\*\*|__)(.+?)\1/g, '$2')
    .replaceAll(/(^|[^\w*])[*_]([^*_\n]+)[*_](?=[^\w*]|$)/g, '$1$2')
    .replaceAll(/~~(.+?)~~/g, '$1');
  return withoutMarkers
    .split(/\n{2,}/)
    .map((paragraph) =>
      paragraph
        .replaceAll(/^[,\s]+|[,\s]+$/g, '')
        .replaceAll(/\s+/g, ' ')
        .trim(),
    )
    .filter((paragraph) => paragraph.length > 0)
    .join('\n\n');
}

/** Line breaks the multiline patterns know about, and two non-ASCII spaces `\s` matches. */
const BREAKS = ['\n', '\n', '\r', '\u2028', '\u2029'];
const SPACES = [' ', ' ', '\t', '\u00a0', '\u3000'];

const STEPS: ReadonlyArray<{
  name: string;
  linear: (text: string) => string;
  old: (text: string) => string;
  tokens: readonly string[];
}> = [
  {
    name: 'fenced code blocks',
    linear: replaceFencedCodeBlocks,
    old: legacy.fencedCode,
    tokens: ['```', '~~~', '`', '~', 'ts', 'a', '\n', '\n', ' ', '```\n', '~~~\n', ...BREAKS],
  },
  {
    name: 'image links',
    linear: stripImageLinks,
    old: legacy.imageLinks,
    tokens: ['!', '[', '![', ']', '(', ')', '](', '![a](', '](b)', 'a', 'b', ...SPACES, ...BREAKS],
  },
  {
    name: 'links',
    linear: stripLinks,
    old: legacy.links,
    tokens: [
      '[',
      '[',
      ']',
      ']',
      '(',
      ')',
      '](',
      '[]',
      '[a](',
      '](b)',
      'a',
      '!',
      ...SPACES,
      ...BREAKS,
    ],
  },
  {
    name: 'autolinks',
    linear: unwrapAutolinks,
    old: legacy.autolinks,
    tokens: ['<', '>', '<http://', '<https://', 'http://', 'https:/', 'a', '/', ...SPACES, '\n'],
  },
  {
    name: 'bare URLs',
    linear: shortenBareUrls,
    old: legacy.bareUrls,
    tokens: [
      'http://',
      'https://',
      'http',
      'https:/',
      'a',
      'b.c',
      '/',
      '?',
      '#',
      '.',
      ',',
      ';',
      ':',
      '!',
      ')',
      ']',
      '>',
      ...SPACES,
      '\n',
    ],
  },
  {
    name: 'footnote refs',
    linear: stripFootnoteRefs,
    old: legacy.footnotes,
    tokens: ['[^', '[', '^', ']', ']', 'a', '1', ...SPACES, ...BREAKS],
  },
  {
    name: 'citation markers',
    linear: stripCitationMarkers,
    old: legacy.citations,
    tokens: ['[', ']', '1', '12', '123', '1234', 'a', '[1]', ...SPACES, ...BREAKS],
  },
  {
    name: 'list markers',
    linear: stripListMarkers,
    old: legacy.listMarkers,
    tokens: ['-', '*', '+', '1', '12', '1234', '.', ')', 'a', ...SPACES, ...BREAKS, ...BREAKS],
  },
  {
    name: 'table separator rows',
    linear: stripTableSeparators,
    old: legacy.tableSeparators,
    tokens: ['|', '|', ':', '-', '---', '----', ':---:', ' ', '\t', 'a', ...BREAKS],
  },
  {
    name: 'thematic breaks',
    linear: stripThematicBreaks,
    old: legacy.thematicBreaks,
    tokens: ['-', '*', '_', '---', ' ', '\t', 'a', '|', ...BREAKS],
  },
  {
    name: 'table rows',
    linear: unwrapTableRows,
    old: legacy.tableRows,
    tokens: ['|', '|', '||', ' ', '\t', 'a', 'b', ...BREAKS],
  },
  {
    name: 'pipes',
    linear: pipesToCommas,
    old: legacy.pipes,
    tokens: ['|', ' ', '  ', '\t', 'a', '\n', ','],
  },
];

describe('speakable steps match the patterns they replaced', () => {
  it.each(STEPS)('$name: 6,000 generated inputs', ({ linear, old, tokens }) => {
    const texts = generateTexts(tokens, 6_000, 18, 20_261_129);
    expect(disagreements(texts, linear, old)).toEqual([]);
  });

  it('the whole cleaner matches the pre-fix cleaner on 6,000 generated replies', () => {
    const tokens = [
      'word',
      'two words',
      ...SPACES,
      ...BREAKS,
      '\n\n',
      '\r\n',
      '[',
      ']',
      '(',
      ')',
      '![',
      '[^',
      '[1]',
      '12',
      '<',
      '>',
      '<b>',
      '</i>',
      'https://a.b/c',
      'http://x.y',
      '?',
      '.',
      ',',
      ';',
      '!',
      '#',
      '## ',
      '> ',
      '- ',
      '* ',
      '+ ',
      '1. ',
      '2) ',
      '|',
      ':',
      '---',
      '`',
      '```',
      '```ts\n',
      '~~~',
      '~~',
      '**',
      '__',
      '_',
      '    ',
    ];
    const texts = generateTexts(tokens, 6_000, 24, 1_129);
    expect(disagreements(texts, toSpeakableText, legacyToSpeakableText)).toEqual([]);
  });
});

describe('replaceFencedCodeBlocks (fixed cases)', () => {
  it.each([
    ['a closed block', 'a\n```js\ncode\n```\nb', 'a\n\n\n\nb'],
    ['an unclosed block runs to the end', 'x\n```\nabc', 'x\n\n\n'],
    ['a marker with no line break after it opens nothing', 'a ```b\nc', 'a ```b\nc'],
    ['a different closing marker does not close', '```\na\n~~~\nb', '\n\n'],
    ['an indented marker is not a fence', '  ```\na\n```', '  ```\na\n```'],
    ['a marker after U+2028 starts a line', 'a\u2028```\nb\n```', 'a\u2028\n\n'],
    ['a marker alone on the last line', '```b', '```b'],
    ['adjacent tilde blocks', '~~~\n~~~\n~~~\nx\n~~~', '\n\n\n\n\n'],
    ['the closing line is taken whole', '```\n```x\ny', '\n\n\ny'],
    ['empty input', '', ''],
  ])('%s', (_label, input, expected) => {
    expect(replaceFencedCodeBlocks(input)).toBe(expected);
    expect(legacy.fencedCode(input)).toBe(expected);
  });
});

describe('replaceHtmlTags (fixed cases: the tag pattern it replaced is not reproduced)', () => {
  it.each([
    ['a line break tag', 'Line one<br/>line two', 'Line one line two'],
    ['a closing tag', 'bold</b> text', 'bold  text'],
    ['upper-case tag names', 'A<DIV class="x">B</DIV>C', 'A B C'],
    ['attributes across a line break', 'x<a\nhref="y">z', 'x z'],
    ['a less-than sign that opens no tag', '1 < 2 and 3 <= 4', '1 < 2 and 3 <= 4'],
    ['a slash without a letter', 'a </ b> c', 'a </ b> c'],
    ['a digit after the bracket', 'a <1> b', 'a <1> b'],
    ['an unclosed tag stays', 'a <b c d', 'a <b c d'],
    ['the first > closes the tag', '<a <b> c>', '  c>'],
    ['back-to-back tags', '<i><b>x</b></i>', '  x  '],
    ['an unclosed tag after a closed one', '<b>x <i y', ' x <i y'],
    ['a non-ASCII letter opens no tag', 'a <é> b', 'a <é> b'],
    ['empty input', '', ''],
  ])('%s', (_label, input, expected) => {
    expect(replaceHtmlTags(input)).toBe(expected);
  });
});

describe('speakable steps stay linear on 200,000-character hostile replies', () => {
  const size = 200_000;
  // Each input is the old pattern's measured worst case and never ends with
  // the character the pattern waits for. Old timings at this size, measured
  // 2026-11-29 on the dev machine: image links 8.4 s, links 18.9 s, autolinks
  // 3.9 s, bare URLs 64.5 s, footnotes 16.2 s, citations 17.6 s, tags 5.8 s,
  // list markers 23.8 s, separator rows 21.6 s, table rows 56.3 s, pipes
  // 19.6 s, paragraph trim 18.5 s.
  it.each([
    // U+2028 ends a line for `^` but not for `[^\n]`: the old opening-line scan ran to the end from every marker (~0.7 s at 100,000).
    ['fence markers after line separators', replaceFencedCodeBlocks, repeatTo('```\u2028', size)],
    ['tilde markers after line separators', replaceFencedCodeBlocks, repeatTo('~~~\u2029x', size)],
    ['image links', stripImageLinks, repeatTo('![', size)],
    ['links', stripLinks, repeatTo('[', size)],
    ['links with targets that never close', stripLinks, repeatTo('[a](', size)],
    ['autolinks', unwrapAutolinks, repeatTo('<http://', size)],
    ['bare URLs', shortenBareUrls, `http://a/${repeatTo('?', size - 10)}x`],
    ['footnote refs', stripFootnoteRefs, `${repeatTo(' ', size - 1)}x`],
    ['footnote refs that never close', stripFootnoteRefs, repeatTo('[^', size)],
    ['citation markers', stripCitationMarkers, `${repeatTo(' ', size - 1)}x`],
    ['HTML tags', replaceHtmlTags, repeatTo('<a ', size)],
    ['list markers', stripListMarkers, `${repeatTo('\n', size - 1)}x`],
    ['table separator rows', stripTableSeparators, `${repeatTo(' ', size - 1)}x`],
    ['thematic breaks', stripThematicBreaks, `${repeatTo('- ', size - 1)}x`],
    ['table rows', unwrapTableRows, `|${repeatTo(' ', size - 2)}x`],
    ['pipes', pipesToCommas, `${repeatTo(' ', size - 1)}x`],
  ])('%s under 500 ms', (_label, step, input) => {
    expect(input.length).toBe(size);
    expect(timeOnce(() => step(input))).toBeLessThan(500);
  });

  it.each([
    ['spaces', `a${repeatTo(' ', size - 2)}x`],
    ['newlines', `${repeatTo('\n', size - 1)}x`],
    ['commas and spaces', `a${repeatTo(', ', size - 2)}x`],
    ['open brackets', repeatTo('[', size)],
    ['open image brackets', repeatTo('![', size)],
    ['URL punctuation', `see http://a/${repeatTo('?.', size - 14)}x`],
    ['pipes and blanks', `|${repeatTo(' \t', size - 2)}x`],
    ['open tags', repeatTo('<a ', size)],
    ['emphasis markers', repeatTo(' *a', size)],
    ['bold markers', repeatTo('**a', size)],
    ['strike markers', repeatTo('~~a', size)],
    ['backticks', repeatTo('`a', size)],
    ['an unclosed fence', `\`\`\`\n${repeatTo('x \n', size - 4)}`],
    ['fence markers after line separators', repeatTo('```\u2028', size)],
    ['fence markers, separators and tildes', repeatTo('~~~\u2029```\u2028', size)],
  ])('toSpeakableText on %s under 500 ms', (_label, input) => {
    expect(timeOnce(() => toSpeakableText(input))).toBeLessThan(500);
  });

  it('prepareSpeakableText on a 200,000-character reply is under 500 ms and still capped', () => {
    const reply = `${repeatTo('A sentence of words. ', size / 2)}${repeatTo('\n', size / 2)}x`;
    let characters = 0;
    expect(
      timeOnce(() => {
        characters = prepareSpeakableText(reply, 12_000).characters;
      }),
    ).toBeLessThan(500);
    expect(characters).toBeLessThanOrEqual(12_000);
  });
});
