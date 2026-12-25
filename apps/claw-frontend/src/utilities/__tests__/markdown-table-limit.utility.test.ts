import { describe, expect, it } from 'vitest';

import { MARKDOWN_TABLE_LIMITS } from '@/constants/markdown-table.constants';
import { tableMarker } from '@/utilities/markdown-table-cut.utility';
import { shortenMarkdownTables } from '@/utilities/markdown-table-limit.utility';

import { cpuMs } from './cpu-time.fixtures';

const SMALL = { maxBodyRows: 3, maxColumns: 3, maxDocumentCost: 27, maxNotices: 2 };

function row(columns: number, cell = 'c'): string {
  return `|${Array.from({ length: columns }, () => cell).join('|')}|`;
}

function table(columns: number, rows: number, prefix = '', cell = 'c'): string {
  return [
    row(columns, 'h'),
    row(columns, '-'),
    ...Array.from({ length: rows }, () => row(columns, cell)),
  ]
    .map((line) => `${prefix}${line}`)
    .join('\n');
}

describe('shortenMarkdownTables — documents within the limits', () => {
  it.each([
    ['no table at all', '# Title\n\nSome text - with a dash | and a pipe.'],
    ['an ordinary table', `Before\n\n${table(8, 40)}\n\nAfter`],
    ['a table at exactly the row limit', table(2, MARKDOWN_TABLE_LIMITS.maxBodyRows)],
    ['a table at exactly the column limit', table(MARKDOWN_TABLE_LIMITS.maxColumns, 3)],
    ['a quoted and a listed table', `${table(3, 4, '> ')}\n\n- item\n\n${table(3, 4, '  ')}`],
    ['CRLF line breaks', `${table(3, 4)}\n`.replaceAll('\n', '\r\n')],
    ['a row with a spare cell', '|a|b|\n|-|-|\n|1|2|3|'],
  ])('returns the same string for %s', (_name, markdown) => {
    const result = shortenMarkdownTables(markdown);

    expect(result.markdown).toBe(markdown);
    expect(result.tables).toEqual([]);
  });
});

describe('shortenMarkdownTables — oversized tables', () => {
  it('keeps the first rows and records what was cut', () => {
    const result = shortenMarkdownTables(`Intro\n\n${table(2, 900)}\n\nOutro`);

    expect(result.tables).toHaveLength(1);
    expect(result.tables[0]).toMatchObject({
      shownRows: 500,
      totalRows: 900,
      shownColumns: 2,
      totalColumns: 2,
    });
    expect(result.markdown.split('\n').filter((line) => line === '|c|c|')).toHaveLength(500);
    expect(result.markdown.startsWith('Intro\n\n|h|h|\n|-|-|\n')).toBe(true);
    expect(result.markdown.endsWith('\n\nOutro')).toBe(true);
    expect(result.markdown).toContain(tableMarker(0));
    expect(result.tables[0]?.sources[0]?.split('\n')).toHaveLength(901);
  });

  it('keeps the first columns of the header, the underline and every row', () => {
    const result = shortenMarkdownTables(table(200, 2));

    expect(result.tables[0]).toMatchObject({ shownColumns: 50, totalColumns: 200, shownRows: 2 });
    for (const line of result.markdown.split('\n').slice(0, 4)) {
      expect(line.split('|')).toHaveLength(52);
    }
  });

  it('spends one budget over the whole document', () => {
    const markdown = Array.from({ length: 10 }, () => table(10, 100)).join('\n\n');
    const result = shortenMarkdownTables(markdown);

    // Each table costs 1,114 units; four fit whole and the fifth gets what is left of 5,000.
    expect(result.tables[0]).toMatchObject({ shownRows: 48, totalRows: 100 });
    expect(result.tables.slice(1).every((cut) => cut.shownColumns === 0)).toBe(true);
    expect(result.tables).toHaveLength(6);
  });

  it.each([
    ['one-column tables with no rows', 1, 0],
    ['one-column tables with one row', 1, 1],
  ])('charges for the tables themselves: %s', (_name, columns, rows) => {
    const markdown = Array.from({ length: 4_000 }, () => table(columns, rows)).join('\n\n');
    const drawn = shortenMarkdownTables(markdown).markdown.match(/^\|-\|$/gmu) ?? [];

    expect(drawn.length).toBeLessThan(1_001);
  });

  it('counts a short row at the width it is drawn', () => {
    const markdown = [row(50, 'h'), row(50, '-'), ...Array.from({ length: 400 }, () => 'x')].join(
      '\n',
    );

    expect(shortenMarkdownTables(markdown).tables[0]).toMatchObject({
      shownRows: 96,
      totalRows: 400,
    });
  });

  it('cuts a huge row of spare cells without a note, since it was never drawn', () => {
    const markdown = `|a|b|\n|-|-|\n|1|2|${'x|'.repeat(20_000)}`;
    const result = shortenMarkdownTables(markdown);

    expect(result.markdown).toBe('|a|b|\n|-|-|\n|1|2|');
    expect(result.tables).toEqual([]);
  });

  it('reads an escaped pipe as part of its cell', () => {
    const result = shortenMarkdownTables(table(2, 4, '', 'a\\|b'), SMALL);

    expect(result.tables[0]).toMatchObject({ totalColumns: 2, shownRows: 3 });
    expect(result.markdown).toContain('|a\\|b|a\\|b|');
  });

  it('gives the notes past the limit to the last note', () => {
    const markdown = Array.from({ length: 6 }, (_, index) =>
      table(3, 5, '', `t${String(index)}`),
    ).join('\n\ntext\n\n');
    const result = shortenMarkdownTables(markdown, SMALL);

    expect(result.tables).toHaveLength(2);
    expect(result.tables[1]?.sources).toHaveLength(5);
    expect(result.markdown).not.toContain('t4');
    expect(result.markdown.match(/text/g)).toHaveLength(5);
  });
});

describe('shortenMarkdownTables — quotes and lists', () => {
  it.each([
    ['a quote', table(2, 9, '> '), '> '],
    ['a nested quote', table(2, 9, '> > '), '> > '],
    ['a list item', `- first\n\n${table(2, 9, '  ')}`, '  '],
    ['a nested list item', `- a\n  - b\n\n${table(2, 9, '    ')}`, '    '],
    ['a footnote', `[^1]: note\n\n${table(2, 9, '    ')}`, '    '],
  ])('cuts a table inside %s and leaves the note inside it', (_name, markdown, prefix) => {
    const result = shortenMarkdownTables(markdown, SMALL);

    expect(result.tables[0]).toMatchObject({ shownRows: 3, totalRows: 9 });
    expect(result.markdown).toContain(`\n${prefix}${tableMarker(0)}`);
    expect(result.tables[0]?.sources[0]).toBe(
      [row(2, 'h'), ...Array.from({ length: 9 }, () => row(2))].join('\n'),
    );
  });

  it('keeps the list marker of a table that opens a list item', () => {
    const markdown = `- |a|b|\n  |-|-|\n${Array.from({ length: 9 }, () => '  |1|2|').join('\n')}`;

    expect(shortenMarkdownTables(markdown, SMALL).markdown.startsWith('- |a|b|\n  |-|-|\n')).toBe(
      true,
    );
    expect(shortenMarkdownTables(markdown, { ...SMALL, maxDocumentCost: 2 }).markdown).toContain(
      `- ${tableMarker(0)}`,
    );
  });
});

describe('shortenMarkdownTables — code is never cut', () => {
  const huge = table(2, 900);

  it.each([
    ['a backtick fence', `\`\`\`md\n${huge}\n\`\`\``],
    ['a tilde fence', `~~~\n${huge}\n~~~`],
    ['a longer fence holding a shorter one', `\`\`\`\`\n\`\`\`\n${huge}\n\`\`\`\``],
    ['a fence still streaming', `Text\n\n\`\`\`\n${huge}`],
    ['a fence in a quote', `> \`\`\`\n${table(2, 900, '> ')}\n> \`\`\``],
    ['a fence in a list item', `- item\n\n  \`\`\`\n${table(2, 900, '  ')}\n  \`\`\``],
    ['an indented code block', `Text\n\n${table(2, 900, '    ')}`],
    ['an HTML comment', `<!--\n\n${huge}\n-->`],
    ['a pre element', `<pre>\n\n${huge}\n</pre>`],
  ])('leaves %s alone', (_name, markdown) => {
    expect(shortenMarkdownTables(markdown).markdown).toBe(markdown);
  });

  it.each([
    ['a closed fence', `\`\`\`\ncode\n\`\`\`\n\n${huge}`],
    ['a quote that ends its own fence', `> \`\`\`\n> code\n\n${huge}`],
    ['a list that ends its own fence', `- \`\`\`\n  code\n\n${huge}`],
    ['backticks that are no fence', `\`\`\` a\`b\n\n${huge}`],
    ['a fence line inside an HTML block', `<div>\n\`\`\`\n\n${huge}`],
    ['a fence line inside a comment', `<!--\n\`\`\`\n-->\n\n${huge}`],
  ])('still cuts the table after %s', (_name, markdown) => {
    expect(shortenMarkdownTables(markdown).tables).toHaveLength(1);
  });
});

describe('shortenMarkdownTables — a streaming message', () => {
  it('stops changing the markdown once the table is past the limit', () => {
    const full = table(3, 40);
    const outputs: string[] = [];
    for (let end = 1; end <= full.length; end += 1) {
      // A line break that has just arrived is the only thing allowed to differ.
      outputs.push(shortenMarkdownTables(full.slice(0, end), SMALL).markdown.replace(/\n+$/u, ''));
    }
    const firstCut = outputs.findIndex((output) => output.includes(tableMarker(0)));
    const settled = new Set(outputs.slice(firstCut + 12));

    expect(firstCut).toBeGreaterThan(0);
    expect(settled.size).toBe(1);
  });
});

/** Linear work: each input is far past what the parser alone could take in seconds. */
describe('shortenMarkdownTables — hostile input stays fast', () => {
  const BUDGET_MS = 1_500;
  it.each([
    ['20,000 columns', table(20_000, 1)],
    ['15,000 rows', table(1, 15_000)],
    ['100,000 rows of padding', `${row(50, 'h')}\n${row(50, '-')}\n${'x\n'.repeat(100_000)}`],
    ['one huge row', `|a|\n|-|\n${'|'.repeat(200_000)}`],
    ['one huge line of pipes', '|-'.repeat(100_000)],
    ['5,000 small tables', Array.from({ length: 5_000 }, () => table(5, 5)).join('\n\n')],
    ['a wall of quote markers', `${'> '.repeat(100_000)}|a|\n${'>\n'.repeat(20_000)}`],
    ['a wall of list markers', `${'- '.repeat(100_000)}x\n${'\n'.repeat(50_000)}`],
    ['a long run of list markers before a word', `${'- '.repeat(100_000)}- x`],
    ['an unclosed tag with many attributes', `<a${' b="c"'.repeat(40_000)}`],
    ['an unclosed quoted attribute', `<a b="${' x='.repeat(60_000)}`],
    ['many open fences', '```\n'.repeat(60_000)],
    ['a delimiter with a long tail', `a|b\n${' -'.repeat(100_000)}x`],
    ['many lazy lines', `> a\n${'b\n'.repeat(100_000)}`],
  ])('%s', (_name, markdown) => {
    const started = cpuMs();
    shortenMarkdownTables(markdown);

    expect(cpuMs() - started).toBeLessThan(BUDGET_MS);
  });
});
