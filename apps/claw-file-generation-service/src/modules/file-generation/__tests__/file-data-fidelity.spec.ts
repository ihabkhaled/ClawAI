import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';

import { convertToXlsx } from '../adapters/xlsx.adapter';
import { FileRenderErrorCode } from '../enums/file-render-error-code.enum';
import { defaultFileRenderLimits } from '../utilities/file-render-limits.utility';
import { parseLocaleNumber } from '../utilities/locale-number.utility';
import { parseMarkdownDocument } from '../utilities/markdown-document.utility';
import { bundleFiles } from '../utilities/zip-bundle.utility';
import { cpuMs } from '../../../common/utilities/__tests__/cpu-time.fixtures';

const limits = defaultFileRenderLimits();

describe('zip of many same-named code blocks', () => {
  const many = 'a.js\n```js\n1\n```\n'.repeat(11_700);

  it('refuses at the file limit before building the rest', () => {
    const blocks = parseMarkdownDocument(many);
    const started = cpuMs();
    expect(() => bundleFiles(many, blocks, limits)).toThrow(
      expect.objectContaining({
        code: FileRenderErrorCode.LIMIT_EXCEEDED,
        message: expect.stringContaining('at most 50 files'),
      }),
    );
    expect(cpuMs() - started).toBeLessThan(2000);
  });

  it('still numbers copies in order, and skips a name already taken', () => {
    const block = (name: string): string => `${name}\n\n\`\`\`js\n1\n\`\`\`\n\n`;
    const markdown = ['a-2.js', 'a.js', 'a.js', 'a.js'].map(block).join('');
    const files = bundleFiles(markdown, parseMarkdownDocument(markdown), limits);
    expect(files.map((file) => file.path)).toEqual([
      'README.md',
      'a-2.js',
      'a.js',
      'a-3.js',
      'a-4.js',
    ]);
  });
});

describe('addresses and phone numbers stay text', () => {
  it.each([
    '192.168.100.200',
    '10.100.200.150',
    '+33 612 345 678',
    '+420601123456',
    '601 123 456',
    '33 612 345 678',
  ])('%j is not a number', (value) => {
    expect(parseLocaleNumber(value, null)).toBeNull();
  });

  it('keeps an address as text even in a column with a decimal comma', () => {
    expect(parseLocaleNumber('192.168.100.200', ',')).toBeNull();
    expect(parseLocaleNumber('+33 612 345 678', ',')).toBeNull();
  });

  it.each([
    ['1 234 567', null, 1_234_567],
    ['12 345 678', null, 12_345_678],
    ['601 123 456', ',', 601_123_456],
    ['601 123 456,50', null, 601_123_456.5],
    ['1.234.567.890', null, 1_234_567_890],
    ['601.123.456', null, 601_123_456],
    ['+5', null, 5],
    ['+1,234,567.5', null, 1_234_567.5],
  ])('%j (mark %j) is still %j', (value, mark, expected) => {
    expect(Number(parseLocaleNumber(value, mark))).toBe(expected);
  });

  it('writes them as text cells in a workbook', async () => {
    const xlsx = await convertToXlsx(
      '| Host | IP | Phone |\n|---|---|---|\n| a | 192.168.100.200 | +33 612 345 678 |\n| b | 10.100.200.150 | +420601123456 |\n| c | 10.100.200.151 | 601 123 456 |',
    );
    const zip = await JSZip.loadAsync(xlsx);
    const sheet = await zip.file('xl/worksheets/sheet1.xml')?.async('string');
    expect(sheet).not.toContain('<v>');
    expect(sheet).toContain('+33 612 345 678');
    expect(sheet).toContain('192.168.100.200');
  });
});
