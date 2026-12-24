/**
 * What the formulas of a workbook show after an edit: the right result, or none. The workbooks come from
 * openpyxl, XlsxWriter and LibreOffice (../fixtures/office-edit, make.py) and from raw markup.
 * office-edit.inspect.mjs takes every result out of the edited file, lets LibreOffice work them all out,
 * and compares (`recalculated`); the cells of `empty` must hold none.
 */
import { readFile } from 'node:fs/promises';

import { cell, row } from './office-edit.fixtures.mjs';

const FIXTURES = '/qa/fixtures/office-edit';
const set = (at, value, sheet) => ({ kind: 'set_cell', cell: at, value, ...(sheet && { sheet }) });
const xmlText = (text) =>
  text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
/** A formula nobody has worked out yet. */
const open = (at, formula) => `<c r="${at}"><f>${xmlText(formula)}</f></c>`;

export async function formulaResults(kit, make, { edit }) {
  const { step, refuses, check, file, job, send, textOf, expects } = kit;
  const { xlsx, rels, partText, same } = make;
  const { known, differs, unknown, sales, rates } = JSON.parse(
    await readFile(`${FIXTURES}/formulas.json`, 'utf8'),
  );
  const fixture = async (name) => file(name, await readFile(`${FIXTURES}/${name}`));
  const down = (column, list, sheet = 'Results') =>
    list.map((_, index) => `${sheet}!${column}${String(index + 1)}`);
  /** Touches numbers, a text, a blank and a condition that most formulas read. */
  const everywhere = [
    set('B2', 12.5, 'Sales'),
    set('A3', 'tea', 'Sales'),
    set('C4', -8, 'Sales'),
    set('F4', 'new', 'Sales'),
  ];

  /** The whole list as raw markup, with nothing worked out. */
  const plain = (at, value) => {
    if (value === null) return '';
    if (typeof value === 'boolean') return `<c r="${at}" t="b"><v>${String(Number(value))}</v></c>`;
    return typeof value === 'number'
      ? cell(at, value)
      : `<c r="${at}" t="inlineStr"><is><t xml:space="preserve">${xmlText(value)}</t></is></c>`;
  };
  const table = (rows) =>
    rows
      .map((values, at) =>
        row(
          at + 1,
          ...values.map((value, column) => plain(`${'ABCDEF'[column]}${String(at + 1)}`, value)),
        ),
      )
      .join('');
  const written = async (list, name) =>
    file(
      name,
      await xlsx([
        { name: 'Sales', rows: table(sales) },
        { name: 'Tax rates', rows: table(rates) },
        {
          name: 'Results',
          rows: list
            .map((formula, index) => {
              const at = index + 1;
              return row(
                at,
                open(`B${String(at)}`, formula),
                open(`C${String(at)}`, `B${String(at)}`),
              );
            })
            .join(''),
        },
      ]),
    );

  const makers = ['openpyxl', 'xlsxwriter', 'libreoffice'];
  for (const maker of [...makers, 'xml']) {
    const source =
      maker === 'xml'
        ? await written(known, 'xml-known.xlsx')
        : await fixture(`${maker}-known.xlsx`);
    await step(
      `formulas (${maker}): ${String(known.length)} results as LibreOffice gives them`,
      async () => {
        await edit(source, everywhere);
        expects({ recalculated: [...down('B', known), ...down('C', known)], complete: true });
      },
    );
    await step(
      `formulas (${maker}): the edited file is converted with its new results`,
      async () => {
        const out = await edit(source, everywhere);
        const { files } = await job('data', [out], 'json', [{ type: 'sheets', keep: [3] }]);
        check((await textOf(files[0])).includes('8.1875'), 'the new totals are not there');
      },
    );
  }

  for (const maker of [...makers, 'xml']) {
    await step(
      `formulas (${maker}): no guess where it is not certain, nor in what reads it`,
      async () => {
        const source =
          maker === 'xml'
            ? await written(unknown, 'xml-unknown.xlsx')
            : await fixture(`${maker}-unknown.xlsx`);
        const out = await edit(source, [...everywhere, set('B4', 31, 'Sales')]);
        const xml = await partText(out, 'xl/worksheets/sheet3.xml');
        check(xml.includes('MEDIAN'), 'not the sheet with the formulas');
        expects({ empty: [...down('B', unknown), ...down('C', unknown)] });
      },
    );
  }

  for (const maker of ['openpyxl', 'xlsxwriter']) {
    await step(`formulas (${maker}): Excel's answer where LibreOffice gives another`, async () => {
      await edit(await fixture(`${maker}-differs.xlsx`), everywhere);
      const [first, second] = [down('B', differs), down('C', differs)];
      const wanted = differs.flatMap(({ excel }, index) => [
        [first[index], excel],
        [second[index], excel],
      ]);
      expects({ saved: Object.fromEntries(wanted) });
    });
  }

  await step(
    'formulas: a total, its share and its tax over two sheets, compared with the original',
    async () => {
      const amounts = [1200.5, 830.25, 99.99, 4100, 15.35];
      const last = amounts.length + 1;
      const lines = amounts.map((amount, index) => {
        const at = String(index + 2);
        return row(
          index + 2,
          cell(`A${at}`, `Item ${at}`),
          cell(`B${at}`, amount),
          open(`C${at}`, `B${at}/B$8`),
        );
      });
      const source = await file(
        'invoice.xlsx',
        await xlsx([
          {
            name: 'Invoice',
            rows: `${row(1, cell('A1', 'Item'), cell('B1', 'Amount'), cell('C1', 'Share'))}${lines.join('')}${row(8, cell('A8', 'Total'), open('B8', `SUM(B2:B${String(last)})`))}`,
          },
          {
            name: 'VAT',
            rows:
              row(1, cell('A1', 'Rate'), cell('B1', 0.14)) +
              row(2, cell('A2', 'VAT'), open('B2', 'ROUND(Invoice!B8*B1,2)')) +
              row(3, cell('A3', 'To pay'), open('B3', 'Invoice!$B$8+B2')) +
              row(4, cell('A4', 'Status'), open('B4', 'IF(B3>7000,"check","ok")')),
          },
        ]),
      );
      const first = await edit(source, [set('B2', 1200.5)]);
      const out = await edit(first, [set('B2', 1300.5)]);
      expects({
        recalculated: ['C2', 'C6', 'B8']
          .map((at) => `Invoice!${at}`)
          .concat(['B2', 'B3', 'B4'].map((at) => `VAT!${at}`)),
        complete: true,
        cells: { 'Invoice!B8': 6346.09, 'VAT!B2': 888.45, 'VAT!B3': 7234.54, 'VAT!B4': 'check' },
      });
      const { files } = await job('compare', [first, out], 'txt', [{ type: 'compare' }]);
      const report = await textOf(files[0]);
      check(report.includes('7234.54') && report.includes('1300.5'), `not compared: ${report}`);
    },
  );

  await step('formulas: filled down, named, dated from 1904, and 4,000 deep', async () => {
    const size = 4000;
    const lines = Array.from({ length: size }, (_, index) => {
      const at = index + 1;
      const text = at === 2 ? 'B1+$D$1*A2' : '';
      const reach = at === 2 ? ` ref="B2:B${String(size)}"` : '';
      const running =
        at === 1
          ? open('B1', 'A1*D1')
          : `<c r="B${String(at)}"><f t="shared" si="0"${reach}>${text}</f></c>`;
      const more =
        at === 1
          ? cell('D1', 2) + open('E1', 'B4000*Rate') + open('F1', 'G1+1') + cell('G1', 40_000, 2)
          : '';
      return row(at, cell(`A${String(at)}`, at / 4), running, more);
    });
    const names =
      '<definedNames><definedName name="Rate">\'Tax rates\'!$B$1</definedName></definedNames>';
    const bytes = await xlsx([
      { name: 'Log', rows: lines.join('') },
      { name: 'Tax rates', rows: row(1, cell('A1', 'VAT'), cell('B1', 0.15)) },
    ]);
    const source = await file(
      'deep.xlsx',
      await make.patch(bytes, {
        'xl/workbook.xml': (xml) =>
          xml
            .replace('<sheets>', '<workbookPr date1904="1"/><sheets>')
            .replace('</sheets>', `</sheets>${names}`),
      }),
    );
    await edit(source, [set('D1', 4), set('G1', '2027-01-05')]);
    expects({
      recalculated: ['B1', 'B2', 'B3999', 'B4000', 'E1', 'F1'].map((at) => `Log!${at}`),
      complete: true,
      cells: { 'Log!B4000': 8_002_000, 'Log!E1': 1_200_300 },
    });
  });

  await step(
    'formulas: circles, arrays, tables and moving names stay empty, the rest does not',
    async () => {
      const rows =
        row(1, cell('A1', 5), open('B1', 'C1+A1'), open('C1', 'B1'), open('D1', 'C1+1')) +
        row(
          2,
          cell('A2', 6),
          '<c r="B2"><f t="array" ref="B2:B3">A1:A2*2</f><v>10</v></c>',
          open('C2', 'SUM(B2:B3)'),
          open('D2', 'SUM(Orders[Amount])'),
          open('E2', 'Moves+A1'),
        ) +
        row(3, cell('A3', 7), '<c r="B3"><v>12</v></c>', open('C3', 'SUM(A1:A3)')) +
        row(6, cell('G6', 'Amount')) +
        row(7, cell('G7', 3));
      const sheet = {
        name: 'S',
        rows,
        after: '<tableParts count="1"><tablePart r:id="rId1"/></tableParts>',
      };
      const extra = {
        'xl/tables/table1.xml':
          '<table xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" id="1" name="Orders" displayName="Orders" ref="G6:G7"><autoFilter ref="G6:G7"/><tableColumns count="1"><tableColumn id="1" name="Amount"/></tableColumns></table>',
        'xl/worksheets/_rels/sheet1.xml.rels': rels([['rId1', 'table', '../tables/table1.xml']]),
      };
      const bytes = await make.patch(await xlsx([sheet], { extra }), {
        'xl/workbook.xml': (xml) =>
          xml.replace(
            '</sheets>',
            '</sheets><definedNames><definedName name="Moves">S!A1</definedName></definedNames>',
          ),
      });
      await edit(await file('strange.xlsx', bytes), [set('A1', 8)]);
      expects({
        recalculated: ['S!C3'],
        empty: ['B1', 'C1', 'D1', 'B2', 'B3', 'C2', 'D2', 'E2'].map((at) => `S!${at}`),
      });
    },
  );

  await step(
    'formulas: the limits of an admin hold, and an endless workbook is still edited in time',
    async () => {
      const source = await fixture('openpyxl-known.xlsx');
      const off = await edit(source, everywhere, [], {
        settings: { 'office-edit.maxCalculatedFormulas': 0 },
      });
      expects({ empty: down('B', known) });
      check((await partText(off, 'xl/worksheets/sheet1.xml')).includes('12.5'), 'the edit is lost');

      const long = 'ab'.repeat(500);
      const size = 5000;
      const lines = Array.from({ length: size }, (_, index) => {
        const at = String(index + 1);
        return row(
          index + 1,
          cell(`A${at}`, long),
          open(`B${at}`, `COUNTIF(A:A,"*a*b*c*")+SUMPRODUCT(--(A$1:A$${String(size)}=A${at}))`),
          open(`C${at}`, index === 0 ? 'A1&A1' : `C${String(index)}&C${String(index)}`),
        );
      });
      const hostile = await file('endless.xlsx', await xlsx([{ name: 'S', rows: lines.join('') }]));
      const started = Date.now();
      await edit(hostile, [set('A1', 'ab')], [], {
        settings: { 'office-edit.maxCalculationMs': 1000 },
      });
      const seconds = (Date.now() - started) / 1000;
      check(seconds < 30, `took ${String(seconds)} s`);
      expects({ skipRecalculation: true });
    },
  );

  await refuses(
    'formulas: a total we cannot work out is never passed on as an old or empty one',
    'UNSUPPORTED_SOURCE',
    async () => {
      const rows =
        row(1, cell('A1', 'Price'), cell('B1', 'Middle')) +
        row(2, cell('A2', 10), cell('B2', 15, 0, 'MEDIAN(A2:A3)')) +
        row(3, cell('A3', 20));
      const source = await file('median.xlsx', await xlsx([{ name: 'S', rows }]));
      const out = await edit(source, [set('A2', 110)]);
      const reply = await send('data', [out], 'csv');
      same(reply.errorParams?.got, 1, 'formulas without a result');
      return reply;
    },
    { reason: 'formula_values' },
  );
}
