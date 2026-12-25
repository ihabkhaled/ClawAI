import { FileFormat } from '@claw/shared-types';

import { testJob } from '../../../core/testing/job.fixture';
import { dataEngine } from '../../data';
import { EditOpKind } from '../enums/office-edit.enum';
import { createOfficeEditEngine, officeEditEngine } from '../office-edit.engine';
import { readPackage, writePackage } from '../utilities/package.utility';
import { edit, rels, xlsx, zipOf } from './office.fixture';
import { cpuMs } from '../../../core/__tests__/cpu-time.fixtures';

/** After an edit a formula shows the result Excel would give, or none at all. */
const NS =
  'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';

type Stored = number | string | boolean | undefined;

const escape = (text: string): string =>
  text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

/** A cell: a number, a text, a boolean, or an error such as `#N/A`; with a formula, its saved result. */
function cell(at: string, value: Stored, formula?: string, attributes = ''): string {
  const f = formula === undefined ? '' : `<f${attributes}>${escape(formula)}</f>`;
  if (value === undefined) {
    return `<c r="${at}">${f}</c>`;
  }
  if (typeof value === 'number') {
    return `<c r="${at}">${f}<v>${String(value)}</v></c>`;
  }
  if (typeof value === 'boolean') {
    return `<c r="${at}" t="b">${f}<v>${String(Number(value))}</v></c>`;
  }
  if (/^#[A-Z]/u.test(value)) {
    return `<c r="${at}" t="e">${f}<v>${value}</v></c>`;
  }
  return formula === undefined
    ? `<c r="${at}" t="inlineStr"><is><t xml:space="preserve">${escape(value)}</t></is></c>`
    : `<c r="${at}" t="str">${f}<v>${escape(value)}</v></c>`;
}

const row = (at: number, ...cells: string[]): string =>
  `<row r="${String(at)}">${cells.join('')}</row>`;

type Book = {
  second?: string;
  names?: string;
  calculation?: string;
  extra?: Record<string, string>;
  sheetHead?: string;
};

/** Two sheets, `Sales` and `Tax rates`. */
function book(rows: string, options: Book = {}): Record<string, string> {
  const {
    second = '',
    names = '',
    calculation = '<calcPr calcId="191029"/>',
    extra = {},
  } = options;
  return xlsx(rows, {
    'xl/workbook.xml': `<workbook ${NS}><sheets><sheet name="Sales" sheetId="1" r:id="rId1"/><sheet name="Tax rates" sheetId="2" r:id="rId3"/></sheets>${names === '' ? '' : `<definedNames>${names}</definedNames>`}${calculation}</workbook>`,
    'xl/_rels/workbook.xml.rels': rels(
      ['rId1', 'worksheet', 'worksheets/sheet1.xml'],
      ['rId2', 'calcChain', 'calcChain.xml'],
      ['rId3', 'worksheet', 'worksheets/sheet2.xml'],
      ['rId4', 'sharedStrings', 'sharedStrings.xml'],
    ),
    'xl/worksheets/sheet1.xml': `<worksheet ${NS}>${options.sheetHead ?? ''}<sheetData>${rows}</sheetData></worksheet>`,
    'xl/worksheets/sheet2.xml': `<worksheet ${NS}><sheetData>${second}</sheetData></worksheet>`,
    ...extra,
  });
}

const set = (at: string, value: unknown, sheet?: string): object => ({
  kind: EditOpKind.SET_CELL,
  cell: at,
  value,
  ...(sheet && { sheet }),
});

/** What the file says a cell shows: undefined when it holds a formula without a result. */
function shownIn(xml: string, at: string): Stored {
  const [, attributes = '', inside = ''] =
    // oxlint-disable-next-line security/detect-non-literal-regexp -- a cell name of this file
    new RegExp(`<c r="${at}"((?: [^>]*[^/])?)>(.*?)</c>`, 'su').exec(xml) ?? [];
  // oxlint-disable-next-line security/detect-unsafe-regex -- one optional part
  const value = /<v(?: [^>]*)?>([^<]*)<\/v>/u.exec(inside)?.[1];
  const type = / t="(\w+)"/u.exec(attributes)?.[1];
  if (value === undefined) {
    return /<v\/>/u.test(inside) ? '' : undefined;
  }
  if (type === 'b') {
    return value === '1';
  }
  const text = value.replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&amp;', '&');
  return type === undefined ? Number(value) : text;
}

async function changed(
  parts: Record<string, string>,
  ...operations: object[]
): Promise<{ at: (cell: string, sheet?: 1 | 2) => Stored; bytes: Buffer; workbook: string }> {
  const {
    result,
    parts: made,
    dispose,
  } = await edit({
    format: FileFormat.XLSX,
    content: await zipOf(parts),
    operations,
  });
  await dispose();
  expect(result).toMatchObject({ ok: true });
  const text = (name: string): string => made.get(name)?.toString('utf8') ?? '';
  return {
    at: (name, sheet = 1) => shownIn(text(`xl/worksheets/sheet${String(sheet)}.xml`), name),
    bytes: await writePackage(made),
    workbook: text('xl/workbook.xml'),
  };
}

/** One formula beside these inputs, worked out after A1 was typed again. */
async function resultOf(formula: string, a1: unknown = 10): Promise<Stored> {
  const rows =
    row(
      1,
      cell('A1', 1),
      cell('B1', 'Tea'),
      cell('C1', 3),
      cell('D1', true),
      cell('H1', undefined, formula),
    ) +
    row(2, cell('A2', 20), cell('B2', 'rice'), cell('C2', 4), cell('D2', false)) +
    row(3, cell('A3', 30.5), cell('B3', 'TEA'), cell('C3', 5), cell('D3', '#N/A')) +
    row(4, cell('A4', '7'), cell('B4', '  two  words '), cell('C4', -6)) +
    row(6, cell('A6', 0.1), cell('B6', 0.2), cell('C6', 0.3), cell('D6', 1.005), cell('E6', 'abc'));
  const second = row(1, cell('A1', 'Tea'), cell('B1', 0.15)) + row(2, cell('A2', 'Rice'));
  const { at } = await changed(book(rows, { second }), set('A1', a1));
  return at('H1');
}

describe('formula results after an edit', () => {
  it.each<[string, Stored]>([
    // Operators, their order, and what counts as a number.
    ['A1+A2*2', 50],
    ['(A1+A2)*2', 60],
    ['-2^2', 4],
    ['2^3^2', 64],
    ['50%*A1', 5],
    ['A1/C5', '#DIV/0!'],
    ['0^0', '#NUM!'],
    ['(-8)^(1/3)', '#NUM!'],
    ['C5', 0],
    ['C5+1', 1],
    ['D1+D1', 2],
    ['A4+1', 8],
    ['E6+1', '#VALUE!'],
    ['D3+A1', '#N/A'],
    ['A6+B6', 0.3],
    ['A6+B6=C6', true],
    ['A6+B6-C6', 0],
    // Comparison: never by case; numbers before text before booleans; a blank is 0 and "".
    ['B1=B3', true],
    ['B1<>B2', true],
    ['B1>A2', true],
    ['D1>B1', true],
    ['C5=0', true],
    ['C5=""', true],
    ['A4=7', false],
    // Text.
    ['B1&" "&A1', 'Tea 10'],
    ['"<"&C5&">"', '<>'],
    ['LEFT(B1)&RIGHT(B1,2)&MID(B2,2,9)', 'Teaice'],
    ['LEN(B4)', 13],
    ['TRIM(B4)', 'two words'],
    ['UPPER(B2)&LOWER(B3)', 'RICEtea'],
    ['MID(B1,0,1)', '#VALUE!'],
    ['CONCATENATE(B1,A1)', 'Tea10'],
    ['_xlfn.CONCAT(A1:B2)', '10Tea20rice'],
    ['IF(A1>5,"",1)', ''],
    // Totals leave out the text and booleans of a range, not of an argument.
    ['SUM(A1:A5)', 60.5],
    ['SUM(D1:D2)', 0],
    ['SUM(A1,TRUE,"3")', 14],
    ['SUM(A1,TRUE())', 11],
    ['SUM(A1,"x")', '#VALUE!'],
    ['SUM(D1:D3)', '#N/A'],
    ['SUM(C:C)', 6.3],
    ['SUM(1:1)', undefined],
    ['SUM(2:2)', 24],
    ['AVERAGE(C1:C4)', 1.5],
    ['AVERAGE(C5)', '#DIV/0!'],
    ['MIN(C1:C9)', -6],
    ['MAX(C5)', 0],
    ['COUNT(A1:D4)', 7],
    ['COUNTA(A1:D5)', 15],
    // Rounding works on the number as written: 1.005 is a half.
    ['ROUND(D6,2)', 1.01],
    ['ROUND(-2.5,0)', -3],
    ['ROUND(0.7*0.15*A1,2)', 1.05],
    ['ROUND(2.1*0.05,2)', 0.11],
    ['ROUND(1234.5,-2)', 1200],
    ['ROUNDUP(-1.21,1)', -1.3],
    ['ROUNDDOWN(-1.29,1)', -1.2],
    ['ABS(C4)', 6],
    // Choices; an argument that is not needed is not looked at.
    ['IF(A1>5,"big","small")', 'big'],
    ['IF(A1>50,1)', false],
    ['IF(A1>5,,1)', 0],
    ['IF(A1>5,1,TODAY())', 1],
    ['IF(D3,1,2)', '#N/A'],
    ['IFERROR(A1/0,"none")', 'none'],
    ['AND(A1>5,D1)', true],
    ['OR(D2,A1>50)', false],
    ['OR(D1,D3)', '#N/A'],
    ['NOT(C5)', true],
    // Conditional totals.
    ['SUMIF(B1:B3,"tea",A1:A3)', 40.5],
    ['SUMIF(A1:A3,">15")', 50.5],
    ['SUMIF(B1:B3,"<>tea",A1:A3)', 20],
    ['SUMIF(B1:B3,"*ic*",A1:A3)', 20],
    ['COUNTIF(A1:A4,7)', 1],
    ['COUNTIF(B1:B5,"")', 1],
    ['COUNTIF(A1:A3,">="&A2)', 2],
    ['SUMIFS(A1:A3,B1:B3,"tea",C1:C3,">3")', 30.5],
    ['COUNTIFS(B1:B3,"tea",C1:C3,3)', 1],
    ['AVERAGEIF(B1:B3,"tea",C1:C3)', 4],
    ['AVERAGEIF(B1:B3,"none",C1:C3)', '#DIV/0!'],
    ['SUMPRODUCT(A1:A3,C1:C3)', 262.5],
    ['SUMPRODUCT((B1:B3="tea")*A1:A3)', 40.5],
    ['SUMPRODUCT(--(A1:A3>15))', 2],
    ['SUMPRODUCT(A1:A3,C1:C2)', '#VALUE!'],
    // Looking up.
    ["VLOOKUP(B3,'Tax rates'!A1:B2,2,FALSE)", 0.15],
    ['VLOOKUP("rice",\'Tax rates\'!$A:$B,2,0)', 0],
    ['VLOOKUP("oil",\'Tax rates\'!A1:B2,2,)', '#N/A'],
    ["VLOOKUP(B3,'Tax rates'!A1:B2,3,FALSE)", '#REF!'],
    ['INDEX(A1:A3,MATCH("rice",B1:B3,0))', 20],
    ['#REF!+A1', '#REF!'],
  ])('%s', async (formula, wanted) => {
    expect(await resultOf(formula)).toBe(wanted);
  });

  it.each([
    ['a function that is not known', 'MEDIAN(A1:A3)'],
    ['the clock', 'A1+TODAY()'],
    ['chance', 'A1*RAND()'],
    ['a place worked out from text', 'INDIRECT("A"&1)'],
    ['an offset', 'SUM(OFFSET(A1,0,0,3,1))'],
    ['a table', 'SUM(Orders[Amount])*A1'],
    ['a name that is not there', 'Rate*A1'],
    ['another workbook', '[1]Sheet1!A1+A1'],
    ['several sheets at once', "SUM('Sales:Tax rates'!A1)"],
    ['a sheet that is not there', 'Gone!A1+A1'],
    ['a list in braces', 'SUM({1,2,3})*A1'],
    ['a range where one value belongs', 'A1:A3*2'],
    ['a range in an IF', 'IF(A1:A3>2,1,0)'],
    ['a crossing of two ranges', 'SUM(A1:B3 A2:C2)'],
    ['a loose lookup', 'VLOOKUP(A1,A1:B3,2)'],
    ['the order of two texts', 'IF(B1>B2,A1,0)'],
    ['a decimal sign that depends on the country', 'A3&" kg "&A1'],
    ['a decimal typed as text', '"1.5"+A1'],
    ['a date typed as text', '"1/2/2026"+A1'],
    ['TRUE as a word, which is translated', 'D1&"!"&A1'],
    ['two different errors in one block', 'SUM(D1:E3,#REF!)+SUM(A1:D3)/0'],
    ['a half that is only noise', 'ROUND(0.7*1.15,2)*A1'],
    ['a whole number that is only noise', 'ROUNDDOWN(0.29*100,0)*A1'],
    ['a whole number with noise on top', 'ROUNDUP(1.1*3,1)*A1'],
    ['letters outside the plain ones', 'UPPER("straße")&A1'],
    ['something no program wrote', 'SUM(A1,'],
  ])('leaves out the result of %s', async (_name, formula) => {
    const { at } = await changed(
      book(
        row(
          1,
          cell('A1', 1),
          cell('B1', 'Tea'),
          cell('D1', true),
          cell('H1', undefined, formula),
          cell('I1', undefined, 'H1+1'),
        ) +
          row(2, cell('A2', 20), cell('B2', 'rice'), cell('E2', '#DIV/0!')) +
          row(3, cell('A3', 30.5), cell('D3', '#N/A')) +
          row(6, cell('A6', 0.1), cell('B6', 0.2), cell('C6', 0.3)),
      ),
      set('A1', 10),
    );
    expect([at('H1'), at('I1')]).toEqual([undefined, undefined]);
  });

  it('leaves out a remainder that is only noise, but not a sum in which it disappears', async () => {
    const rows = row(
      1,
      cell('A1', 1),
      cell('B1', 0.2),
      cell('C1', undefined, '(0.1+B1-0.3)*A1'),
      cell('D1', undefined, 'C1+1'),
    );
    const { at } = await changed(book(rows), set('A1', 10));
    expect([at('C1'), at('D1')]).toEqual([undefined, 1]);
  });

  it('follows a chain over two sheets, and writes booleans, texts and errors as such', async () => {
    const rows =
      row(1, cell('A1', 10), cell('B1', 20, "A1*'Tax rates'!A1"), cell('C1', false, 'B1>50')) +
      row(2, cell('A2', 'ok', 'IF(C1,"high","ok")'), cell('B2', -0.025, '1/(B1-60)'));
    const second = row(1, cell('A1', 2), cell('B1', 21, 'Sales!B1+1'));
    const { at, workbook } = await changed(book(rows, { second }), set('A1', 30));
    expect([at('B1'), at('C1'), at('A2'), at('B2'), at('B1', 2)]).toEqual([
      60,
      true,
      'high',
      '#DIV/0!',
      61,
    ]);
    expect(workbook).toContain('fullCalcOnLoad="1"');
  });

  it('works out a long column that was filled down, and one written from the bottom up', async () => {
    const size = 5000;
    const rows = Array.from({ length: size }, (_, index) => {
      const at = index + 1;
      const filled =
        at === 1
          ? '<c r="B1"><f>A1</f><v>1</v></c>'
          : `<c r="B${String(at)}"><f t="shared" si="0"${at === 2 ? ` ref="B2:B${String(size)}"` : ''}>${at === 2 ? 'B1+A2' : ''}</f><v>${String(at)}</v></c>`;
      const up = at === size ? 'A1' : `C${String(at + 1)}+1`;
      return row(at, cell(`A${String(at)}`, 1), filled, cell(`C${String(at)}`, size - index, up));
    }).join('');
    const { at } = await changed(book(rows), set('A1', 11));
    expect([at(`B${String(size)}`), at('C1')]).toEqual([size + 10, size + 10]);
  });

  it('moves only the loose references of a formula that was filled down', async () => {
    const rows =
      row(
        1,
        cell('A1', 2),
        cell('B1', 5),
        cell('C1', 10, 'A1*$B$1', ' t="shared" ref="C1:C2" si="3"'),
      ) + row(2, cell('A2', 3), cell('B2', 9), '<c r="C2"><f t="shared" si="3"/><v>15</v></c>');
    const { at } = await changed(book(rows), set('B1', 6));
    expect([at('C1'), at('C2')]).toEqual([12, 18]);
  });

  it('follows a name with a fixed place, and no other', async () => {
    const names =
      '<definedName name="Rate">\'Tax rates\'!$A$1</definedName><definedName name="Moves">Sales!A1</definedName><definedName name="Twice">Rate*2</definedName>';
    const rows = row(
      1,
      cell('A1', 10),
      cell('B1', 2, 'A1*rate'),
      cell('C1', 10, 'Moves'),
      cell('D1', 4, 'Twice+A1'),
    );
    const second = row(1, cell('A1', 0.2));
    const { at } = await changed(book(rows, { second, names }), set('A1', 20));
    expect([at('B1'), at('C1'), at('D1')]).toEqual([4, undefined, undefined]);
  });

  it('gives no result to a circle, to an array formula, or to what reads them', async () => {
    const rows =
      row(1, cell('A1', 1), cell('B1', 1, 'C1+A1'), cell('C1', 1, 'B1'), cell('D1', 1, 'C1')) +
      row(2, cell('E2', 2, 'A1:A2*2', ' t="array" ref="E2:E3"'), cell('F2', 2, 'SUM(E2:E3)')) +
      row(3, cell('E3', 0), cell('F3', 9, 'A1+8'));
    const { at } = await changed(book(rows), set('A1', 5));
    expect(['B1', 'C1', 'D1', 'E2', 'E3', 'F2'].map((name) => at(name))).toEqual(
      Array.from({ length: 6 }),
    );
    expect(at('F3')).toBe(13);
  });

  describe('a saved result the edit does not change', () => {
    const rows = (steady: string): string =>
      row(1, cell('A1', 1), cell('B1', 5, steady), cell('C1', 6, 'A1+B1')) + row(2, cell('B2', 5));

    it('is used when its formula is not one we know', async () => {
      const { at } = await changed(book(rows('MEDIAN(B2:B3)')), set('A1', 2));
      expect([at('B1'), at('C1')]).toEqual([5, 7]);
    });

    it('is not used when it depends on the clock', async () => {
      const second = row(1, cell('A1', 5, 'TODAY()'));
      const { at } = await changed(book(rows("MEDIAN('Tax rates'!A1)"), { second }), set('A1', 2));
      expect([at('B1'), at('C1')]).toEqual([5, undefined]);
    });

    it('is not used when it contradicts what it reads', async () => {
      const { at } = await changed(book(rows('B2+1')), set('A1', 2));
      expect(at('C1')).toBeUndefined();
    });
  });

  it('gives no result where our own reading of the file did not match before the edit', async () => {
    const { at } = await changed(
      book(row(1, cell('A1', 1), cell('B1', 99, 'A1+1'), cell('C1', 3, 'A1+2'))),
      set('A1', 2),
    );
    expect([at('B1'), at('C1')]).toEqual([undefined, 4]);
  });

  it('works out every formula of a file whose maker saved placeholders', async () => {
    const rows =
      row(1, cell('A1', 1), cell('B1', 0, 'A1+B3'), cell('C1', 0, 'B3*2')) +
      row(2, cell('B2', 4), cell('C2', 0, 'MEDIAN(B2:B3)'), cell('D2', 0, 'A1+C2')) +
      row(3, cell('B3', 5, undefined));
    const calculation = '<calcPr calcId="124519" fullCalcOnLoad="1"/>';
    const { at, bytes } = await changed(book(rows, { calculation }), set('A1', 2));
    expect([at('B1'), at('C1'), at('D2')]).toEqual([7, 10, undefined]);
    // A second edit must not take the placeholder of C2 for a result either.
    const again = await edit({
      format: FileFormat.XLSX,
      content: bytes,
      operations: [set('A1', 3)],
    });
    await again.dispose();
    const xml = again.parts.get('xl/worksheets/sheet1.xml')?.toString('utf8') ?? '';
    expect([shownIn(xml, 'B1'), shownIn(xml, 'D2')]).toEqual([8, undefined]);
  });

  it('still trusts a saved result in the second edit of a good file', async () => {
    const rows =
      row(1, cell('A1', 1), cell('B1', 5, 'MEDIAN(B2)'), cell('C1', 6, 'A1+B1')) +
      row(2, cell('B2', 5));
    const { bytes } = await changed(book(rows), set('A1', 2));
    const again = await edit({
      format: FileFormat.XLSX,
      content: bytes,
      operations: [set('A1', 3)],
    });
    await again.dispose();
    const xml = again.parts.get('xl/worksheets/sheet1.xml')?.toString('utf8') ?? '';
    expect(shownIn(xml, 'C1')).toBe(8);
  });

  it.each([
    ['is worked out by hand', { calculation: '<calcPr calcMode="manual"/>' }],
    ['counts the shown digits only', { calculation: '<calcPr fullPrecision="0"/>' }],
    ['reads text the way Lotus did', { sheetHead: '<sheetPr transitionEvaluation="1"/>' }],
  ])('leaves a workbook alone that %s', async (_name, options) => {
    const { at } = await changed(
      book(row(1, cell('A1', 1), cell('B1', 2, 'A1+1')), options),
      set('A1', 5),
    );
    expect(at('B1')).toBeUndefined();
  });

  it('reads shared texts without their pronunciation, and no text it is not sure of', async () => {
    const extra = {
      'xl/sharedStrings.xml': `<sst ${NS}><si><r><t>Am</t></r><r><t>an &amp; Co</t></r><rPh sb="0" eb="1"><t>XX</t></rPh></si><si><t>a_x000D_b</t></si><si><t> loose</t></si></sst>`,
    };
    const rows = row(
      1,
      cell('A1', 1),
      '<c r="B1" t="s"><v>0</v></c><c r="C1" t="s"><v>1</v></c><c r="D1" t="s"><v>2</v></c><c r="E1"/>',
      cell('F1', undefined, 'B1&A1'),
      cell('G1', undefined, 'C1&A1'),
      cell('H1', undefined, 'D1&A1'),
      cell('I1', undefined, 'E1&A1'),
    );
    const { at } = await changed(book(rows, { extra }), set('A1', 2));
    expect(['F1', 'G1', 'H1', 'I1'].map((name) => at(name))).toEqual([
      'Aman & Co2',
      undefined,
      undefined,
      '2',
    ]);
  });
});

describe('a workbook that wants too much', () => {
  const editWith = async (
    settings: Partial<
      Record<'maxCalculatedFormulas' | 'maxCalculationMs' | 'maxCalculationBytes', number>
    >,
    rows: string,
  ): Promise<string> => {
    const { job, dispose } = await testJob({
      engine: officeEditEngine.id,
      inputs: [
        { format: FileFormat.XLSX, content: await zipOf(book(rows)) },
        { format: FileFormat.JSON, content: JSON.stringify({ operations: [set('A1', 2)] }) },
      ],
      outputFormat: FileFormat.XLSX,
    });
    const engine = createOfficeEditEngine({
      enabled: true,
      maxOperations: 10,
      maxInflatedBytes: 100_000_000,
      maxCalculatedFormulas: 1000,
      maxCalculationMs: 5000,
      maxCalculationBytes: 10_000_000,
      ...settings,
    });
    const result = await engine.run(job);
    if (!result.ok) {
      throw new Error(result.errorCode);
    }
    const { readFile } = await import('node:fs/promises');
    const parts = await readPackage(await readFile(result.outputs[0].path), {
      maxEntries: 100,
      maxInflatedBytes: 100_000_000,
    });
    await dispose();
    return parts.get('xl/worksheets/sheet1.xml')?.toString('utf8') ?? '';
  };
  const small = row(1, cell('A1', 1), cell('B1', 2, 'A1+1'), cell('C1', 3, 'B1+1'));

  it('keeps to the number of formulas and the size an admin set; 0 turns it off', async () => {
    expect(shownIn(await editWith({}, small), 'C1')).toBe(4);
    const one = await editWith({ maxCalculatedFormulas: 1 }, small);
    expect([shownIn(one, 'B1'), shownIn(one, 'C1')]).toEqual([3, undefined]);
    expect(shownIn(await editWith({ maxCalculatedFormulas: 0 }, small), 'B1')).toBeUndefined();
    expect(shownIn(await editWith({ maxCalculationBytes: 50 }, small), 'B1')).toBeUndefined();
  });

  it.each([
    [
      'every cell counted by every other',
      (at: number) => `COUNTIF(A:A,"*a*b*c*")+SUM(A$1:A${String(at)})`,
    ],
    [
      'texts that double',
      (at: number) => (at === 1 ? 'A1&"x"' : `B${String(at - 1)}&B${String(at - 1)}`),
    ],
    ['brackets in brackets', () => `${'('.repeat(3000)}A1${')'.repeat(3000)}`],
    ['a sum of thousands of terms', () => Array.from({ length: 3000 }, () => 'A1').join('+')],
    ['the whole sheet times itself', () => 'SUMPRODUCT(A:XFD*A:XFD)'],
  ])(
    'stops in time: %s',
    async (_name, formula) => {
      const lines = Array.from({ length: 2000 }, (_, index) => {
        const at = index + 1;
        const text = at === 1 ? cell('A1', 1) : cell(`A${String(at)}`, 'ab'.repeat(200));
        return row(at, text, cell(`B${String(at)}`, 1, formula(at)));
      }).join('');
      const started = cpuMs();
      await editWith({ maxCalculationMs: 200, maxCalculatedFormulas: 5000 }, lines);
      expect(cpuMs() - started).toBeLessThan(15_000);
    },
    20_000,
  );
});

describe('the next message about the same file', () => {
  it('converts an edited workbook with its new totals', async () => {
    const rows =
      row(1, cell('A1', 'Item'), cell('B1', 'Price')) +
      row(2, cell('A2', 'Tea'), cell('B2', 10)) +
      row(3, cell('A3', 'Total'), cell('B3', 10, 'SUM(B2:B2)'));
    const { bytes } = await changed(book(rows), set('B2', 12.5));
    const { job, dispose } = await testJob({
      engine: dataEngine.id,
      inputs: [{ format: FileFormat.XLSX, content: bytes }],
      outputFormat: FileFormat.CSV,
    });
    const result = await dataEngine.run(job);
    await dispose();
    expect(result).toMatchObject({ ok: true });
  });
});
