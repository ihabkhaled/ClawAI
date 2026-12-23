import { FileErrorCode, FileFormat } from '@claw/shared-types';
import { afterEach, describe, expect, it } from 'vitest';

import { EditOpKind, EditReason } from '../enums/office-edit.enum';
import type { OfficePackage } from '../types/office-edit.types';
import {
  carried,
  moved,
  movedFormula,
  movedSpan,
  removedBy,
  unmoved,
} from '../utilities/moved-references.utility';
import { edit, rels, xlsx, zipOf } from './office.fixture';

const cleanups: (() => Promise<void>)[] = [];
afterEach(async () => {
  await Promise.all(cleanups.splice(0).map((dispose) => dispose()));
});

const NS =
  'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const rowsGone = (...rows: number[]) => removedBy({ kind: EditOpKind.DELETE_ROWS, rows });
const columnsGone = (...columns: string[]) =>
  removedBy({ kind: EditOpKind.DELETE_COLUMNS, columns });

const label = (ref: string, words: string): string =>
  `<c r="${ref}" t="inlineStr"><is><t>${words}</t></is></c>`;
const amount = (ref: string, value: number): string => `<c r="${ref}"><v>${String(value)}</v></c>`;
const formula = (ref: string, text: string, stored: number): string =>
  `<c r="${ref}"><f>${text}</f><v>${String(stored)}</v></c>`;
const row = (number: number, ...cells: string[]): string =>
  `<row r="${String(number)}">${cells.join('')}</row>`;

/** Item, Jan and Feb; rent, power and tea; a total under each month. */
const COSTS = [
  row(1, label('A1', 'Item'), label('B1', 'Jan'), label('C1', 'Feb')),
  row(2, label('A2', 'Rent'), amount('B2', 100), amount('C2', 110)),
  row(3, label('A3', 'Power'), amount('B3', 20), amount('C3', 22)),
  row(4, label('A4', 'Tea'), amount('B4', 3), amount('C4', 4)),
  row(5, label('A5', 'Total'), formula('B5', 'SUM(B2:B4)', 123), formula('C5', 'SUM(C2:C4)', 136)),
].join('');

const sheetXml = (rows: string, { before = '', after = '' } = {}): string =>
  `<worksheet ${NS}>${before}<sheetData>${rows}</sheetData>${after}</worksheet>`;

const twoSheets = (second: string, names = ''): Record<string, string> => ({
  'xl/workbook.xml': `<workbook ${NS}><sheets><sheet name="Sales" sheetId="1" r:id="rId1"/><sheet name="Year" sheetId="2" r:id="rId3"/></sheets>${names}<calcPr/></workbook>`,
  'xl/_rels/workbook.xml.rels': rels(
    ['rId1', 'worksheet', 'worksheets/sheet1.xml'],
    ['rId2', 'calcChain', 'calcChain.xml'],
    ['rId3', 'worksheet', 'worksheets/sheet2.xml'],
  ),
  'xl/worksheets/sheet2.xml': sheetXml(second),
});

async function remove(
  operation: object,
  rows: string,
  extra: Record<string, string> = {},
): Promise<{ result: unknown; part: (name?: string) => string }> {
  const { result, parts, dispose } = await edit({
    format: FileFormat.XLSX,
    content: await zipOf(xlsx(rows, extra)),
    operations: [operation],
  });
  cleanups.push(dispose);
  const read = (pack: OfficePackage, name: string): string =>
    pack.get(name)?.toString('utf8') ?? '';
  return { result, part: (name = 'xl/worksheets/sheet1.xml') => read(parts, name) };
}

const deleteRows = (...rows: number[]): object => ({ kind: EditOpKind.DELETE_ROWS, rows });
const refused = {
  ok: false,
  errorCode: FileErrorCode.UNSUPPORTED_SOURCE,
  errorParams: { reason: EditReason.UNSUPPORTED_STRUCTURE },
};

describe('references after a deletion', () => {
  it('counts places forth and back', () => {
    expect([1, 4, 5, 9].map((line) => moved(line, [2, 3, 7]))).toEqual([1, 2, 3, 6]);
    expect([1, 2, 3, 6].map((line) => unmoved(line, [2, 3, 7]))).toEqual([1, 4, 5, 9]);
  });

  it('shrinks a run, keeps one that reaches the edge, and says when nothing is left', () => {
    expect(movedSpan([2, 9], rowsGone(2, 9))).toEqual([2, 7]);
    expect(movedSpan([1, 1_048_576], rowsGone(5))).toEqual([1, 1_048_576]);
    expect(movedSpan([4, 5], rowsGone(4, 5))).toBeNull();
  });

  it.each([
    ['SUM(B2:B9)', 'SUM(B2:B8)'],
    ['SUM($B$2:$B$9)*B10', 'SUM($B$2:$B$8)*B9'],
    ['SUM(B:B)+SUM(2:9)', 'SUM(B:B)+SUM(2:8)'],
    ['SUM($7:$9)', 'SUM($6:$8)'],
    ['IF(A7="B7:B9",LOG10(B8),0)', 'IF(A6="B7:B9",LOG10(B7),0)'],
    ["Other!B9+'Costs'!B9+costs!B9", "Other!B9+'Costs'!B8+costs!B8"],
    ['sum(b2:b9)', 'sum(B2:B8)'],
    ['Items[B9]+B9', 'Items[B9]+B8'],
    ['SUM(B9:B2)', 'SUM(B8:B2)'],
    ['TODAY()+1.5', 'TODAY()+1.5'],
  ])('reads %s as %s when row 5 goes', (before, after) => {
    const where = { sheet: 'Costs', own: 'Costs', removed: rowsGone(5) };
    expect(movedFormula(before, where)).toBe(after);
  });

  it('follows deleted columns, past Z too', () => {
    const where = { sheet: 'Costs', own: 'Costs', removed: columnsGone('C') };
    expect(movedFormula('SUM(B2:D2)+$AA$1+SUM(D:E)+SUM(3:4)', where)).toBe(
      'SUM(B2:C2)+$Z$1+SUM(C:D)+SUM(3:4)',
    );
  });

  it.each(['B5*2', 'SUM(B5:C5)', 'SUM(Jan:Costs!B2)', "SUM('Jan:Costs'!B2)", `'6" pipe'!B2`])(
    'refuses %s when row 5 goes: it would count something else or nothing',
    (text) => {
      const where = { sheet: 'Costs', own: 'Costs', removed: rowsGone(5) };
      expect(() => movedFormula(text, where)).toThrow();
    },
  );

  it('carries a shared formula on, but not its fixed marks', () => {
    expect(carried('B2*$C$1+$D2', { columns: 1, rows: 3 })).toBe('C5*$C$1+$D5');
    expect(() => carried('A1', { columns: -1, rows: 0 })).toThrow();
  });
});

describe('deleting rows and columns of a workbook', () => {
  it('moves the rest up, and the totals count what is left', async () => {
    const { result, part } = await remove(deleteRows(3), COSTS);
    expect(result).toMatchObject({ ok: true });
    expect(part()).not.toContain('Power');
    expect(part()).toContain(row(3, label('A3', 'Tea'), amount('B3', 3), amount('C3', 4)));
    expect(part()).toContain('<c r="B4"><f>SUM(B2:B3)</f><v>103</v></c>');
    expect(part()).toContain('<c r="C4"><f>SUM(C2:C3)</f><v>114</v></c>');
  });

  it('takes several rows at once, by the places they had before', async () => {
    const { part } = await remove(deleteRows(4, 2), COSTS);
    expect(part()).toContain('<c r="B3"><f>SUM(B2:B2)</f><v>20</v></c>');
  });

  it('takes a column out with its width', async () => {
    const { part } = await remove({ kind: EditOpKind.DELETE_COLUMNS, columns: ['B'] }, '', {
      'xl/worksheets/sheet1.xml': sheetXml(COSTS, {
        before: '<cols><col min="1" max="2" width="9"/><col min="3" max="3" width="20"/></cols>',
      }),
    });
    expect(part()).not.toContain('Jan');
    expect(part()).toContain('<c r="B5"><f>SUM(B2:B4)</f><v>136</v></c>');
    expect(part()).toContain('<col min="1" max="1" width="9"/><col min="2" max="2" width="20"/>');
  });

  it('does not trust a total the file got wrong before', async () => {
    const wrong = COSTS.replace('<v>123</v>', '<v>999</v>');
    const { part } = await remove(deleteRows(3), wrong);
    expect(part()).toContain('<c r="B4"><f>SUM(B2:B3)</f></c>');
  });

  it('refuses when a cell reads the deleted row by itself', async () => {
    const rows = `${COSTS}${row(6, formula('B6', 'B3*2', 40))}`;
    expect((await remove(deleteRows(3), rows)).result).toMatchObject(refused);
  });

  it('gives each cell of a shared formula its own text', async () => {
    const rows = [
      row(1, amount('A1', 1), '<c r="B1"><f t="shared" ref="B1:B3" si="0">A1*2</f><v>2</v></c>'),
      row(2, amount('A2', 2), '<c r="B2"><f t="shared" si="0"/><v>4</v></c>'),
      row(3, amount('A3', 3), '<c r="B3"><f t="shared" si="0"/><v>6</v></c>'),
    ].join('');
    const { part } = await remove(deleteRows(1), rows);
    expect(part()).toContain('<c r="B1"><f>A1*2</f><v>4</v></c>');
    expect(part()).toContain('<c r="B2"><f>A2*2</f><v>6</v></c>');
  });

  it('follows on another sheet and in a name', async () => {
    const extra = twoSheets(
      row(1, formula('A1', 'Sales!B5*12', 1476)),
      '<definedNames><definedName name="Costs">Sales!$B$2:$B$4</definedName></definedNames>',
    );
    const { part } = await remove({ ...deleteRows(3), sheet: 'Sales' }, COSTS, extra);
    expect(part('xl/worksheets/sheet2.xml')).toContain('<f>Sales!B4*12</f><v>1236</v>');
    expect(part('xl/workbook.xml')).toContain('Sales!$B$2:$B$3');
  });

  it('follows in a chart, which reads its points again', async () => {
    const chart = `<c:chart xmlns:c="urn:c"><c:numRef><c:f>Sales!$B$2:$B$4</c:f><c:numCache><c:v>100</c:v></c:numCache></c:numRef></c:chart>`;
    const { part } = await remove(deleteRows(3), COSTS, { 'xl/charts/chart1.xml': chart });
    expect(part('xl/charts/chart1.xml')).toContain('<c:f>Sales!$B$2:$B$3</c:f></c:numRef>');
  });

  it('moves joined cells, rules, links, the filter and the frozen header', async () => {
    const { part } = await remove(deleteRows(3), '', {
      'xl/worksheets/sheet1.xml': sheetXml(COSTS, {
        before:
          '<sheetViews><sheetView workbookViewId="0"><pane ySplit="3" topLeftCell="A4" state="frozen"/><selection sqref="B9"/></sheetView></sheetViews>',
        after:
          '<autoFilter ref="A1:C4"/><mergeCells count="2"><mergeCell ref="A3:C3"/><mergeCell ref="A7:B8"/></mergeCells>' +
          '<conditionalFormatting sqref="B3:B5"><cfRule type="expression" priority="1"><formula>$B3&gt;50</formula></cfRule></conditionalFormatting>' +
          '<dataValidations count="1"><dataValidation type="whole" sqref="C3"><formula1>1</formula1></dataValidation></dataValidations>' +
          '<hyperlinks><hyperlink ref="A4" location="x"/></hyperlinks>',
      }),
    });
    const xml = part();
    expect(xml).toContain('<pane ySplit="2" topLeftCell="A3" state="frozen"/>');
    expect(xml).toContain('<autoFilter ref="A1:C3"/>');
    expect(xml).toContain('<mergeCells count="1"><mergeCell ref="A6:B7"/></mergeCells>');
    expect(xml).toContain('<conditionalFormatting sqref="B3:B4">');
    expect(xml).toContain('<formula>$B3&gt;50</formula>');
    expect(xml).not.toContain('dataValidation');
    expect(xml).toContain('<hyperlink ref="A3"');
  });

  it('keeps a chart beside the rows it stood at', async () => {
    const drawing =
      '<x:d xmlns:x="urn:x"><x:from><x:col>4</x:col><x:row>6</x:row></x:from><x:to><x:col>9</x:col><x:row>12</x:row></x:to></x:d>';
    const { part } = await remove(deleteRows(3), COSTS, {
      'xl/worksheets/_rels/sheet1.xml.rels': rels(['rId1', 'drawing', '../drawings/drawing1.xml']),
      'xl/drawings/drawing1.xml': drawing,
    });
    expect(part('xl/drawings/drawing1.xml')).toContain('<x:row>5</x:row></x:from>');
    expect(part('xl/drawings/drawing1.xml')).toContain('<x:row>11</x:row></x:to>');
  });

  it.each([
    [
      'an Excel table',
      {
        'xl/worksheets/_rels/sheet1.xml.rels': rels(['rId1', 'table', '../tables/table1.xml']),
        'xl/tables/table1.xml': `<table ${NS} ref="A1:C4"/>`,
      },
    ],
    [
      'a pivot table that reads it',
      {
        'xl/pivotCache/pivotCacheDefinition1.xml': `<p ${NS}><worksheetSource ref="A1:B5" sheet="Sales"/></p>`,
      },
    ],
    ['a run of sheets', twoSheets(row(1, formula('A1', 'SUM(Sales:Year!B2)', 1)))],
    [
      'a joined cell whose text would go',
      {
        'xl/worksheets/sheet1.xml': sheetXml(COSTS, {
          after: '<mergeCells count="1"><mergeCell ref="A3:A4"/></mergeCells>',
        }),
      },
    ],
    [
      'an array formula',
      {
        'xl/worksheets/sheet1.xml': sheetXml(
          `${COSTS}${row(7, '<c r="A7"><f t="array" ref="A7">SUM(B2:B4)</f></c>')}`,
        ),
      },
    ],
  ])('refuses in a sheet with %s, and makes no file', async (_name, extra) => {
    expect((await remove(deleteRows(3), COSTS, extra)).result).toMatchObject(refused);
  });

  it.each([{ rows: [] }, { rows: [0] }, { rows: [1_048_577] }, {}, { rows: ['3'] }])(
    'takes %j for no plan',
    async (operation) => {
      const { result } = await remove({ kind: EditOpKind.DELETE_ROWS, ...operation }, COSTS);
      expect(result).toMatchObject({ ok: false, errorParams: { reason: EditReason.BAD_PLAN } });
    },
  );
});
