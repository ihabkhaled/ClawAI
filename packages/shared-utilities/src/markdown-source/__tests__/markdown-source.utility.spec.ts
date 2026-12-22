import { describe, expect, it } from 'vitest';

import {
  escapeMarkdown,
  fencedMarkdown,
  plainTextToBoundedMarkdown,
  plainTextToMarkdown,
  tableToBoundedMarkdown,
  tableToMarkdown,
} from '../markdown-source.utility';

describe('escapeMarkdown', () => {
  it('escapes every ASCII punctuation mark and nothing else', () => {
    expect(escapeMarkdown('a*b_c [d](e) <f> #1 | مرحبا 中')).toBe(
      'a\\*b\\_c \\[d\\]\\(e\\) \\<f\\> \\#1 \\| مرحبا 中',
    );
  });
});

describe('plainTextToMarkdown', () => {
  it('breaks every line hard and keeps paragraphs apart', () => {
    expect(plainTextToMarkdown('one\r\ntwo\n\n\nthree')).toBe('one\\\ntwo\n\nthree');
  });

  it('keeps indentation, which would otherwise start a code block or vanish', () => {
    expect(plainTextToMarkdown('    four\n\tone tab')).toBe(
      '&nbsp;&nbsp;&nbsp;&nbsp;four\\\n&nbsp;&nbsp;&nbsp;&nbsp;one tab',
    );
  });

  it('escapes what would be read as a heading, list or rule', () => {
    expect(plainTextToMarkdown('# h\n1. n\n---')).toBe('\\# h\\\n1\\. n\\\n\\-\\-\\-');
  });
});

describe('tableToMarkdown', () => {
  it('pads short rows and flattens newlines inside a cell', () => {
    expect(tableToMarkdown([['a', 'b'], ['line1\nline2']])).toBe(
      '| a | b |\n| --- | --- |\n| line1 line2 |  |',
    );
  });

  it('is empty for no rows', () => {
    expect(tableToMarkdown([])).toBe('');
  });

  it('takes two hundred thousand rows without overflowing the stack', () => {
    const rows = Array.from({ length: 200_000 }, () => ['x']);
    expect(tableToMarkdown(rows).length).toBeGreaterThan(1_000_000);
  });
});

describe('fencedMarkdown', () => {
  it('uses a fence longer than any run of backticks inside', () => {
    expect(fencedMarkdown('a\n```\nb')).toBe('````\na\n```\nb\n````');
  });
});

describe('bounded building', () => {
  it('stops plain text at the limit and says so', () => {
    const built = plainTextToBoundedMarkdown('line\n'.repeat(1_000), 100);

    expect(built.cut).toBe(true);
    expect(built.markdown.length).toBeLessThanOrEqual(100);
    expect(built.markdown.startsWith('line\\\nline')).toBe(true);
  });

  it('keeps the start of one enormous line', () => {
    const built = plainTextToBoundedMarkdown('*'.repeat(10_000), 100);

    expect(built).toEqual({ markdown: '\\*'.repeat(50), cut: true });
  });

  it('stops a table at the last whole row that fits', () => {
    const rows = Array.from({ length: 1_000 }, () => ['a', 'b']);

    const built = tableToBoundedMarkdown(rows, 100);

    expect(built.cut).toBe(true);
    expect(built.markdown.length).toBeLessThanOrEqual(100);
    expect(built.markdown.endsWith('| a | b |')).toBe(true);
  });

  it('cuts nothing that fits', () => {
    expect(plainTextToBoundedMarkdown('a\n\nb', 100)).toEqual({ markdown: 'a\n\nb', cut: false });
    expect(tableToBoundedMarkdown([['a']], 100)).toEqual({
      markdown: '| a |\n| --- |',
      cut: false,
    });
  });
});
