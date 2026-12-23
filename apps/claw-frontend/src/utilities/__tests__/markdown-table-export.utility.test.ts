import { describe, expect, it } from 'vitest';

import {
  buildMarkdownTableCsv,
  markdownTableCsvCell,
  shortenedTableMessage,
} from '@/utilities/markdown-table-export.utility';

const LABELS = {
  shortened: '{shownRows}/{totalRows} rows, {shownColumns}/{totalColumns} columns',
  hidden: 'not shown',
  download: 'Download',
};

describe('markdownTableCsvCell', () => {
  it.each([
    '=HYPERLINK("http://evil.test","x")',
    '=1+1',
    '+cmd|calc',
    '-2+3+cmd',
    '@SUM(A1)',
    '＝1+1',
    '＠x',
    ' =1+1',
    '\u200B=1+1',
    '\u202E+cmd|calc',
    '\uFE66SUM(A1)',
  ])('stops %s from running as a formula', (cell) => {
    expect(markdownTableCsvCell(cell).startsWith(`"'`)).toBe(true);
  });

  it.each(['-5', '+3.5', '-12,5', '-40%', '12', 'a=b', ''])('leaves %s as written', (cell) => {
    expect(markdownTableCsvCell(cell)).toBe(`"${cell}"`);
  });

  it('quotes every cell, doubles quotes and unescapes a pipe', () => {
    expect(markdownTableCsvCell(' say "hi"; =1 \\| 2 ')).toBe('"say ""hi""; =1 | 2"');
  });
});

describe('buildMarkdownTableCsv', () => {
  it('writes the header and every row with a byte order mark', () => {
    expect(buildMarkdownTableCsv(['| a | b |\n| 1 | =2 |\n3'])).toBe(
      '\uFEFF"a","b"\r\n"1","\'=2"\r\n"3"\r\n',
    );
  });

  it('separates two tables with an empty line', () => {
    expect(buildMarkdownTableCsv(['a|\n1|', 'b|\n2|'])).toBe(
      '\uFEFF"a"\r\n"1"\r\n\r\n"b"\r\n"2"\r\n',
    );
  });
});

describe('shortenedTableMessage', () => {
  const table = { shownRows: 500, totalRows: 900, shownColumns: 2, totalColumns: 2, sources: [] };

  it('fills in the counts', () => {
    expect(shortenedTableMessage(table, LABELS)).toBe('500/900 rows, 2/2 columns');
  });

  it('says a table that was not drawn is only in the download', () => {
    expect(shortenedTableMessage({ ...table, shownRows: 0, shownColumns: 0 }, LABELS)).toBe(
      'not shown',
    );
  });
});
