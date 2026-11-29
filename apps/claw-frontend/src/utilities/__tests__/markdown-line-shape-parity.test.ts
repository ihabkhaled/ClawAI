import { describe, expect, it } from 'vitest';

import { readAtxHeading } from '@/utilities/atx-heading.utility';
import { extractThreadToc } from '@/utilities/thread-article-toc.utility';
import { markdownToHtml } from '@/utilities/thread-document-export.utility';
import {
  exportBulletItemOf,
  exportHeadingOf,
  exportOrderedItemOf,
} from '@/utilities/thread-export-line.utility';

import { generateTexts, timeOf } from './linear-text-fixtures';

// 2026-11-29: the heading and list-line patterns these parsers replaced, kept here only for parity.
// The heading pattern is cubic, so the generated lines are short.
const OLD_ATX_HEADING = /^ {0,3}(#{1,6})[ \t]+(.+?)[ \t]*#*[ \t]*$/u;
const OLD_EXPORT_HEADING = /^(#{1,6})\s+(.*)$/u;
const OLD_EXPORT_BULLET = /^\s*[-*+]\s+(.*)$/u;
const OLD_EXPORT_ORDERED = /^\s*\d+[.)]\s+(.*)$/u;

const LINE_TOKENS = [
  ' ',
  ' ',
  '  ',
  '\t',
  '#',
  '##',
  '#######',
  'a',
  'b c',
  '-',
  '*',
  '+',
  '1',
  '23',
  '.',
  ')',
  ' ',
  ' ',
  '\r',
  ' ',
];

describe('readAtxHeading reads what the table-of-contents pattern read', () => {
  it('same level and text on 20,000 generated lines', () => {
    for (const line of generateTexts(LINE_TOKENS, 20_000, 9, 21)) {
      const old = OLD_ATX_HEADING.exec(line);
      const expected =
        old?.[1] === undefined || old[2] === undefined
          ? null
          : { level: old[1].length, text: old[2] };
      expect(readAtxHeading(line)).toStrictEqual(expected);
    }
  });

  it('keeps hand-picked cases', () => {
    expect(readAtxHeading('## Title ##')).toStrictEqual({ level: 2, text: 'Title' });
    expect(readAtxHeading('#  ')).toStrictEqual({ level: 1, text: ' ' });
    expect(readAtxHeading('# ')).toBeNull();
    expect(readAtxHeading('    # code')).toBeNull();
    expect(readAtxHeading('####### seven')).toBeNull();
  });

  it('a heading followed by 200,000 spaces is read in under 500 ms', () => {
    // The old pattern took 1.8 s at 2,000 spaces and did not finish in 90 s at 20,000.
    const markdown = `# a${' '.repeat(200_000)}x\n\n## Next`;
    let items: ReturnType<typeof extractThreadToc> = [];
    expect(timeOf(() => (items = extractThreadToc(markdown)))).toBeLessThan(500);
    expect(items.map((item) => item.text)).toStrictEqual(['a x', 'Next']);
  });
});

describe('the Thread HTML export reads list and heading lines as before', () => {
  const lines = generateTexts(LINE_TOKENS, 20_000, 10, 23);

  it('headings', () => {
    for (const line of lines) {
      const old = OLD_EXPORT_HEADING.exec(line);
      const expected =
        old?.[1] === undefined || old[2] === undefined
          ? null
          : { level: old[1].length, text: old[2] };
      expect(exportHeadingOf(line)).toStrictEqual(expected);
    }
  });

  it('bullet and ordered items', () => {
    for (const line of lines) {
      expect(exportBulletItemOf(line)).toBe(OLD_EXPORT_BULLET.exec(line)?.[1] ?? null);
      expect(exportOrderedItemOf(line)).toBe(OLD_EXPORT_ORDERED.exec(line)?.[1] ?? null);
    }
  });

  it('a line with 200,000 spaces before a line separator is exported in under 500 ms', () => {
    // The old patterns took 0.5-0.7 s at 20,000 spaces, growing with the square of the length.
    const spaces = ' '.repeat(200_000);
    const markdown = [`#${spaces}x `, `-${spaces}x `, `1.${spaces}x `].join('\n');
    expect(timeOf(() => markdownToHtml(markdown))).toBeLessThan(500);
  });
});
