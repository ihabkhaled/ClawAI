import { describe, expect, it } from 'vitest';

import { csvSafeCell } from '../csv-cell.utility';

describe('csvSafeCell', () => {
  it.each([
    '=HYPERLINK("http://evil","x")',
    '+cmd|" /C calc"!A0',
    '@SUM(A1)',
    '-2+3',
    '-1+cmd',
    '+A1',
    '=1,5',
    '\t=1',
    '\r=1',
    '\n=1',
    '\t-5',
    // Full-width, small and raised signs: some programs and languages read them as the plain ones.
    '\uFF1DHYPERLINK("http://evil","x")',
    '\uFF0Bcmd|x',
    '\uFF0D1+cmd',
    '\uFF20SUM(1)',
    '\uFE66A1',
    // Characters nobody sees in front of the sign.
    '\u200B=1+1',
    '\u200F=1+1',
    '\u202E@SUM(A1)',
    '\uFEFF=1+1',
    '\u00AD=1+1',
    '\u3164=1+1',
    '\u{E0020}=1+1',
    '\u0000=1+1',
    '\u200B\u2060\uFF1D1+1',
  ])('puts a quote in front of %j', (cell) => {
    expect(csvSafeCell(cell)).toBe(`'${cell}`);
  });

  it.each([
    '',
    'plain',
    'a=b',
    '-',
    '-5',
    '+5',
    '-12,5',
    '-1.234,56',
    '-1 234,5',
    "-1'234",
    '-5%',
    '-1.5e-7',
    '-\u0661\u0662\u066B\u0665',
    '+201001234567',
    '+20 (100) 123',
    '4500.50',
    '\u200Fنص',
    '\u200B',
  ])('leaves %j alone', (cell) => {
    expect(csvSafeCell(cell)).toBe(cell);
  });

  it('stays quick on a very long cell', () => {
    const started = performance.now();
    csvSafeCell(`-${'1'.repeat(2_000_000)}x`);
    csvSafeCell(`${'\u200B'.repeat(2_000_000)}x`);
    expect(performance.now() - started).toBeLessThan(2000);
  });
});
