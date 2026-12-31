import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';

import { convertToXlsx } from '../adapters/xlsx.adapter';

const read = async (markdown: string, path: string): Promise<string> => {
  const zip = await JSZip.loadAsync(await convertToXlsx(markdown, null));
  return (await zip.file(path)?.async('string')) ?? '';
};

const table = (rows: string[]): string => ['| Item | Amount |', '|---|---|', ...rows].join('\n');

// The live answer (2026-12-31): the total came as a second table under its own heading, so the file
// had a "Total" sheet holding the formula as text, and the sheet of expenses had no total at all.
const BUDGET = [
  '# Monthly Budget',
  '## Expenses',
  table(['| Rent | 1200 |', '| Food | 450 |', '| Transport | 90 |', '| Internet | 35 |']),
  '## Total',
  table(['| Total | =SUM(B2:B5) |']),
].join('\n\n');

describe('Excel totals', () => {
  it('puts a total written as its own table under the rows it adds up, as a working formula', async () => {
    const sheet = await read(BUDGET, 'xl/worksheets/sheet1.xml');

    expect(sheet).toContain('<c r="B6"><f>SUM(B2:B5)</f><v>1775</v></c>');
    // The filter stops above the total, so sorting leaves it where it is.
    expect(sheet).toContain('<autoFilter ref="A1:B5"/>');
    expect(await read(BUDGET, 'xl/workbook.xml')).not.toContain('name="Total"');
  });

  it.each([
    ['AVERAGE', '2.5'],
    ['MIN', '1'],
    ['MAX', '4'],
    ['COUNT', '2'],
  ])('writes %s over its own column', async (name, value) => {
    const markdown = table(['| a | 1 |', '| b | 4 |', `| c | =${name}(B2:B3) |`]);

    expect(await read(markdown, 'xl/worksheets/sheet1.xml')).toContain(
      `<c r="B4"><f>${name}(B2:B3)</f><v>${value}</v></c>`,
    );
  });

  // Nothing else may come alive: a model's text can be steered by a page or a file it read.
  it.each([
    '=HYPERLINK("http://evil","x")',
    '=SUM(B2:B3)+HYPERLINK("http://evil")',
    "=SUM('[other.xlsx]S'!B2:B3)",
    '=SUM(Sheet2!B2:B3)',
    "=cmd' /C calc'!A0",
    '=WEBSERVICE(B2)',
    '=SUM(B2:B4)',
    '=SUM(B3:B2)',
    '=SUM(B2:B1048577)',
  ])('keeps %s as text', async (value) => {
    const sheet = await read(
      table(['| a | 1 |', '| b | 4 |', `| c | ${value} |`]),
      'xl/worksheets/sheet1.xml',
    );

    expect(sheet).not.toContain('<f>');
    expect(sheet).toContain('t="inlineStr"');
  });

  it('leaves two ordinary tables with the same columns on their own sheets', async () => {
    const markdown = ['## May', table(['| a | 1 |']), '## June', table(['| a | 2 |'])].join('\n\n');

    expect(await read(markdown, 'xl/workbook.xml')).toContain('name="June"');
  });
});

// Each formula reads its whole range: 8,000 whole-column sums blocked the process for 43 seconds.
describe('Excel totals: a bound on the work', () => {
  it('leaves formulas as text once their ranges add up to the workbook read budget', async () => {
    const rows = Array.from({ length: 2000 }, () => '| 1 | =SUM(A2:A2001) |');

    const sheet = await read(table(rows), 'xl/worksheets/sheet1.xml');

    expect(sheet.match(/<f>/gu)).toHaveLength(250);
    expect(sheet).toContain('=SUM(A2:A2001)');
  });
});
