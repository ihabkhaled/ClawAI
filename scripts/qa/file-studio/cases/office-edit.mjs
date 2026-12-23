/**
 * Office files changed in place, mail merge, and two documents compared, through the real worker:
 * edits that keep the design, right-to-left text, limits, broken and hostile files, honest refusals.
 * office-edit.inspect.mjs opens every output again with LibreOffice and three Python libraries.
 */
import { cell, fixtures, row } from './office-edit.fixtures.mjs';
import { formulaResults } from './office-edit.formulas.mjs';
import { mergeAndCompare } from './office-edit.merge.mjs';

const ENGINE = 'office-edit';
const keepAuthor = { type: 'metadata', keep: true };
const dropAuthor = { type: 'metadata', keep: false };
const because = (reason) => ({ reason });

export async function run(kit) {
  const { step, refuses, check, file, job, send, bytesOf, textOf, load, expects } = kit;
  const make = fixtures(kit);
  const { word, docx, xlsx, pptx, plan, textBox, partsOf, partText, shown, same } = make;
  const { Paragraph, TextRun } = word;

  /** One in-place edit that must work. */
  const edit = async (source, operations, ops = [], extra = {}) => {
    const inputs = operations.length === 0 ? [source] : [source, await plan(...operations)];
    const { files } = await job(ENGINE, inputs, source.format, ops, extra);
    check(files.length === 1 && files[0].bytes > 0, 'not one file');
    return files[0];
  };
  const tryEdit = async (source, operations, ops = [], extra = {}) =>
    send(ENGINE, [source, await plan(...operations)], source.format, ops, extra);
  const page = (xml) => ({
    changes: { 'word/document.xml': (old) => old.replace(/<w:p>.*?<\/w:p>/su, xml) },
  });

  // ---------------------------------------------------------------- Word, in place

  const tableRow = (texts, isHeader) =>
    new word.TableRow({
      tableHeader: isHeader,
      children: texts.map(
        (text) =>
          new word.TableCell({
            shading: { fill: isHeader ? 'D9E2F3' : 'FFFFFF' },
            children: [new Paragraph(text)],
          }),
      ),
    });
  const letter = await file(
    'letter.docx',
    await docx(
      [
        new Paragraph({ text: 'Service agreement', heading: word.HeadingLevel.HEADING_1 }),
        new Paragraph({
          children: [
            new TextRun('This agreement is with '),
            new TextRun({ text: 'Acme ', bold: true }),
            new TextRun({ text: 'Trading', bold: true, italics: true }),
            new TextRun(' from 1 May. Acme Trading pays monthly.'),
          ],
        }),
        new Paragraph({ text: 'First item', bullet: { level: 0 } }),
        new Paragraph({ text: 'Second item', bullet: { level: 0 } }),
        new word.Table({
          rows: [tableRow(['Month', 'Amount'], true), tableRow(['May', '100'], false)],
        }),
      ],
      {
        creator: 'Omar Secret',
        section: {
          headers: {
            default: new word.Header({ children: [new Paragraph('Acme Trading, private')] }),
          },
          footers: {
            default: new word.Footer({ children: [new Paragraph('Page for Acme Trading')] }),
          },
        },
      },
    ),
  );

  await step('docx: a name split across runs changes in body, header and footer', async () => {
    const out = await edit(letter, [
      { kind: 'replace_text', find: 'Acme Trading', replace: 'Nile Foods' },
    ]);
    const parts = await partsOf(out);
    const all = Object.entries(parts)
      .filter(([name]) => name.startsWith('word/') && name.endsWith('.xml'))
      .map(([, bytes]) => bytes.toString('utf8'))
      .join('');
    check(!shown(all).join('\n').includes('Acme'), 'the old name is still there');
    same(all.match(/Nile Foods/gu)?.length, 4, 'new names');
    const before = await partsOf(letter);
    for (const name of ['word/styles.xml', 'word/numbering.xml']) {
      check(parts[name].equals(before[name]), `${name} changed`);
    }
    check(/<w:b\/>(?:(?!<w:t).)*<w:t[^>]*>Nile Foods/su.test(all), 'bold lost');
    expects({ has: ['with Nile Foods from 1 May', 'Page for Nile Foods'], hasNot: ['Acme'] });
  });

  await step('docx: a new list item and a new row look like their neighbours', async () => {
    const out = await edit(letter, [
      { kind: 'insert_after', anchor: 'Second item', text: 'Third item' },
      { kind: 'append_table_row', table: 1, cells: ['June', '200'] },
      { kind: 'set_paragraph', anchor: 'Service agreement', text: 'Supply agreement' },
      { kind: 'delete_paragraph', anchor: 'First item' },
    ]);
    const xml = await partText(out, 'word/document.xml');
    same(
      shown(xml).filter((text) => !text.includes('pays monthly')),
      [
        'Supply agreement',
        'Second item',
        'Third item',
        'Month',
        'Amount',
        'May',
        '100',
        'June',
        '200',
      ],
      'paragraphs',
    );
    same(xml.match(/<w:numPr>/gu)?.length, 2, 'list items');
    check(/Heading1.*?Supply agreement/su.test(xml), 'heading style lost');
    expects({ has: ['Supply agreement', 'Third item', 'June'], hasNot: ['First item'] });
  });

  await step(
    'docx: a row added under the header row alone is not a second header row',
    async () => {
      const source = await file(
        'empty-table.docx',
        await docx([new word.Table({ rows: [tableRow(['Month', 'Amount'], true)] })]),
      );
      const out = await edit(source, [{ kind: 'append_table_row', table: 1, cells: ['May', '1'] }]);
      const xml = await partText(out, 'word/document.xml');
      same(xml.match(/<w:tblHeader/gu)?.length, 1, 'header rows');
    },
  );

  await step('docx: a row under empty cells gets the look those cells were given', async () => {
    const mark = '<w:pPr><w:rPr><w:b/><w:color w:val="C00000"/></w:rPr></w:pPr>';
    const box = `<w:tc><w:tcPr><w:tcW w:w="2500" w:type="dxa"/></w:tcPr><w:p>${mark}</w:p></w:tc>`;
    const table = `<w:tbl><w:tblPr><w:tblW w:w="5000" w:type="dxa"/></w:tblPr><w:tblGrid><w:gridCol w:w="2500"/><w:gridCol w:w="2500"/></w:tblGrid><w:tr>${box}${box}</w:tr></w:tbl><w:p/>`;
    const source = await file('form.docx', await docx(['X'], page(table)));
    const out = await edit(source, [{ kind: 'append_table_row', table: 1, cells: ['Mona', '5'] }]);
    const xml = await partText(out, 'word/document.xml');
    check(
      /<w:r><w:rPr><w:b\/><w:color w:val="C00000"\/><\/w:rPr><w:t>Mona/u.test(xml),
      xml.slice(-900),
    );
    expects({ has: ['Mona'] });
  });

  await step('docx: a new paragraph never repeats an id that must be unique', async () => {
    const intro =
      '<w:p w14:paraId="1A2B3C4D" w14:textId="77777777" xmlns:w14="http://schemas.microsoft.com/office/word/2010/wordml"><w:bookmarkStart w:id="0" w:name="start"/><w:r><w:t>Intro</w:t></w:r><w:bookmarkEnd w:id="0"/></w:p>';
    const source = await file('ids.docx', await docx(['X'], page(intro)));
    const out = await edit(source, [{ kind: 'insert_after', anchor: 'Intro', text: 'Next' }]);
    const xml = await partText(out, 'word/document.xml');
    same(xml.match(/paraId="1A2B3C4D"/gu)?.length, 1, 'paragraph ids');
    same(xml.match(/w:name="start"/gu)?.length, 1, 'bookmarks');
  });

  await step('docx: an address on several lines stays on several lines', async () => {
    const source = await file(
      'address.docx',
      await docx(['Send to: ADDRESS today', 'Phone', 'End']),
    );
    const out = await edit(source, [
      { kind: 'replace_text', find: 'ADDRESS', replace: '12 Nile St\nCairo\nEgypt' },
      { kind: 'set_paragraph', anchor: 'Phone', text: 'Phone:\t0100\nFax:\t0200' },
    ]);
    same(
      shown(await partText(out, 'word/document.xml')),
      ['Send to: 12 Nile St\nCairo\nEgypt today', 'Phone:\t0100\nFax:\t0200', 'End'],
      'lines',
    );
    expects({ has: ['12 Nile St\nCairo\nEgypt today'] });
  });

  await step('docx: a text box changes in the shape and in its fallback copy', async () => {
    const source = await file(
      'box.docx',
      await docx(['Intro', 'End'], {
        changes: {
          'word/document.xml': (xml) =>
            xml.replace('</w:p>', `</w:p>${textBox('Side note 555-1234')}`),
        },
      }),
    );
    const out = await edit(source, [
      { kind: 'set_paragraph', anchor: 'Side note', text: 'Call 19000' },
      { kind: 'replace_text', find: 'Intro', replace: 'Preface' },
    ]);
    const xml = await partText(out, 'word/document.xml');
    same(xml.match(/Call 19000/gu)?.length, 2, 'copies');
    check(!xml.includes('Side note'), 'the old note is still there');
    expects({ has: ['Preface', 'Call 19000'], hasNot: ['Side note'] });
  });

  await step('docx: an anchor means the paragraph that is it or starts with it', async () => {
    const source = await file(
      'report.docx',
      await docx([
        'Contents: Results 2',
        new Paragraph({ text: 'Results', heading: word.HeadingLevel.HEADING_1 }),
        'The Results are good.',
        'Results of May are bad.',
        'As said, The Results are good.',
      ]),
    );
    const out = await edit(source, [
      { kind: 'set_paragraph', anchor: 'Results', text: 'Outcome' },
      { kind: 'insert_after', anchor: 'The Results', text: 'More below.' },
    ]);
    same(
      shown(await partText(out, 'word/document.xml')).slice(0, 5),
      [
        'Contents: Results 2',
        'Outcome',
        'The Results are good.',
        'More below.',
        'Results of May are bad.',
      ],
      'paragraphs',
    );
  });

  await step('docx: plain spaces and quotes in a request find the typographic ones', async () => {
    const source = await file(
      'typeset.docx',
      await docx(['The client\u2019s fee is 1\u00a0000\u00a0EUR for \u201cDesign\u201d.']),
    );
    const out = await edit(source, [
      { kind: 'replace_text', find: "client's fee is 1 000 EUR", replace: 'fee is 2 000 EUR' },
      { kind: 'replace_text', find: '"Design"', replace: 'design' },
    ]);
    same(
      shown(await partText(out, 'word/document.xml')),
      ['The fee is 2 000 EUR for design.'],
      'text',
    );
  });

  const rtl = (text, look = {}) => new TextRun({ text, rightToLeft: true, ...look });
  const arabic = await file(
    'خطاب.docx',
    await docx([
      new Paragraph({
        bidirectional: true,
        children: [rtl('السيد أحمد '), rtl('علي', { bold: true })],
      }),
      new Paragraph({ bidirectional: true, children: [rtl('تاريخ التسليم: 5 مايو')] }),
    ]),
  );
  await step('docx: Arabic text stays right to left, in changed and new paragraphs', async () => {
    const out = await edit(arabic, [
      { kind: 'replace_text', find: 'أحمد علي', replace: 'محمود حسن', wholeWord: true },
      { kind: 'insert_after', anchor: 'تاريخ التسليم', text: 'مكان التسليم: القاهرة' },
    ]);
    const xml = await partText(out, 'word/document.xml');
    same(
      shown(xml),
      ['السيد محمود حسن', 'تاريخ التسليم: 5 مايو', 'مكان التسليم: القاهرة'],
      'paragraphs',
    );
    same(xml.match(/<w:bidi\/>/gu)?.length, 3, 'right-to-left paragraphs');
    check(/<w:rtl\/>(?:(?!<w:r>).)*مكان/su.test(xml), 'right-to-left run lost');
    expects({ has: ['محمود حسن', 'مكان التسليم'], hasNot: ['أحمد'] });
  });

  await step('docx: a paragraph that becomes Arabic turns right to left, and back', async () => {
    const bold = { text: 'Payment (2026).', bold: true, size: 32 };
    const source = await file(
      'terms.docx',
      await docx([new Paragraph({ children: [new TextRun(bold)] }), 'Thank you']),
    );
    const text = 'الدفع (2027).';
    const out = await edit(source, [
      { kind: 'set_paragraph', anchor: 'Payment', text },
      { kind: 'insert_after', anchor: 'Thank you', text: 'شكرا.' },
    ]);
    const xml = await partText(out, 'word/document.xml');
    same(xml.match(/<w:bidi\/>/gu)?.length, 2, 'right-to-left paragraphs');
    check(/<w:szCs w:val="32"\/>/u.test(xml) && /<w:bCs(?:\/| )/u.test(xml), 'look lost');
    expects({ has: [text, 'Thank you', 'شكرا.'], pages: 1 });
    const back = await edit(out, [{ kind: 'set_paragraph', anchor: 'الدفع', text: 'Due (2027).' }]);
    check(/<w:bidi w:val="0"\/>/u.test(await partText(back, 'word/document.xml')), 'still rtl');
  });

  await step('docx: a picture and its place survive the edit byte for byte', async () => {
    const png = await load('sharp')({
      create: { width: 60, height: 40, channels: 3, background: '#1565c0' },
    })
      .png()
      .toBuffer();
    const image = new word.ImageRun({
      type: 'png',
      data: png,
      transformation: { width: 60, height: 40 },
    });
    const source = await file(
      'logo.docx',
      await docx([new Paragraph({ children: [image, new TextRun('Our logo')] }), 'Text']),
    );
    const out = await edit(source, [
      { kind: 'set_paragraph', anchor: 'Our logo', text: 'New logo' },
    ]);
    const parts = await partsOf(out);
    const media = Object.keys(parts).filter((name) => name.startsWith('word/media/'));
    check(media.length === 1 && parts[media[0]].equals(png), 'picture changed');
    check(/<w:drawing>/u.test(parts['word/document.xml'].toString('utf8')), 'drawing lost');
    expects({ has: ['New logo'], pictures: 1 });
  });

  const change = { kind: 'replace_text', find: 'monthly', replace: 'yearly' };
  await step('docx: the author leaves the file when asked, and only then', async () => {
    const kept = await edit(letter, [change], [keepAuthor]);
    check((await partText(kept, 'docProps/core.xml')).includes('Omar Secret'), 'author lost');
    const cleaned = await edit(letter, [change], [dropAuthor]);
    check(!(await partText(cleaned, 'docProps/core.xml')).includes('Omar Secret'), 'author kept');
    check((await partText(cleaned, 'word/document.xml')).includes('yearly'), 'edit lost');
  });

  await step('docx: an edit is not refused because there is no author to remove', async () => {
    const blank = await make.patch(await bytesOf(letter), {
      'docProps/core.xml': (xml) => xml.replaceAll(/>[^<]+</gu, '><'),
    });
    const out = await edit(await file('no-author.docx', blank), [change], [dropAuthor]);
    check((await partText(out, 'word/document.xml')).includes('yearly'), 'edit lost');
  });

  await step('docx: a file from Word for the web (document2.xml) is edited too', async () => {
    const moved = Object.fromEntries(
      Object.entries(await partsOf(letter)).map(([name, bytes]) => [
        name.replace(/^word\/(_rels\/)?document\.xml/u, 'word/$1document2.xml'),
        name === '[Content_Types].xml' || name === '_rels/.rels'
          ? bytes.toString('utf8').replaceAll('word/document.xml', 'word/document2.xml')
          : bytes,
      ]),
    );
    await edit(await file('web.docx', await make.zipOf(moved)), [change]);
    expects({ has: ['pays yearly', 'Page for Acme'], hasNot: ['monthly'] });
  });

  // ---------------------------------------------------------------- Excel, in place

  const sales = await file(
    'sales.xlsx',
    await xlsx([
      {
        name: 'Sales',
        rows:
          row(1, cell('A1', 'Item', 1), cell('B1', 'Price', 1), cell('C1', 'Due', 1)) +
          row(2, cell('A2', 'Tea'), cell('B2', 10, 3), cell('C2', 46_000, 2)) +
          row(3, cell('A3', 'Rice'), cell('B3', 20, 3), cell('C3', 46_010, 2)) +
          row(5, cell('A5', 'Total', 1), cell('B5', 30, 3, 'SUM(B2:B3)')),
      },
      {
        name: 'ملخص',
        rows:
          row(1, cell('A1', 'الإجمالي'), cell('B1', 30, 0, 'Sales!B5'), cell('C1', 60, 0, 'B1*2')) +
          row(2, cell('A2', 'ثابت'), cell('B2', 7, 0, '3+4')),
      },
    ]),
  );

  await step('xlsx: a new price keeps its look and no old total is left beside it', async () => {
    const out = await edit(sales, [{ kind: 'set_cell', cell: 'B2', value: 110 }]);
    const one = await partText(out, 'xl/worksheets/sheet1.xml');
    const two = await partText(out, 'xl/worksheets/sheet2.xml');
    check(/<c r="B2" s="3"><v>110<\/v><\/c>/u.test(one), 'style or value lost');
    check(!/<f>SUM\(B2:B3\)<\/f><v>30/u.test(one), 'the old total is still stored');
    check(!/<v>(?:30|60)<\/v>/u.test(two), 'an old total is still stored on the other sheet');
    check(/<f>3\+4<\/f><v>7<\/v>/u.test(two), 'a value that did not change was thrown away');
    expects({ cells: { 'Sales!B2': 110, 'Sales!B5': 130, 'ملخص!B1': 130, 'ملخص!C1': 260 } });
  });

  await step('xlsx: an edited total is passed on with its new value', async () => {
    const out = await edit(sales, [{ kind: 'set_cell', cell: 'B2', value: 110 }]);
    const { files } = await job('data', [out], 'csv', [{ type: 'sheets', keep: [1] }]);
    check((await textOf(files[0])).includes('Total,130'), 'not the new total');
  });

  await step('xlsx: a safe formula, a sheet with an Arabic name, and frozen panes', async () => {
    const out = await edit(sales, [
      { kind: 'set_cell', cell: 'B6', formula: '=ROUND(AVERAGE(B2:B3),1)' },
      { kind: 'set_cell', sheet: 'ملخص', cell: 'D4', value: 'مراجعة' },
      { kind: 'freeze_panes', rows: 1, columns: 1 },
    ]);
    const xml = await partText(out, 'xl/worksheets/sheet1.xml');
    check(/<pane [^>]*state="frozen"/u.test(xml), 'no pane');
    expects({ cells: { 'Sales!B6': 15, 'ملخص!D4': 'مراجعة' } });
  });

  await step('xlsx: freezing works on a sheet that was saved scrolled down', async () => {
    const lines = Array.from({ length: 60 }, (_, index) => index + 1);
    const source = await file(
      'scrolled.xlsx',
      await xlsx([
        {
          name: 'Log',
          before:
            '<sheetViews><sheetView tabSelected="1" topLeftCell="A40" workbookViewId="0"><selection activeCell="A50" sqref="A50"/></sheetView></sheetViews>',
          rows: lines.map((at) => row(at, cell(`A${String(at)}`, `Line ${String(at)}`))).join(''),
        },
      ]),
    );
    const out = await edit(source, [{ kind: 'freeze_panes', rows: 1, columns: 0 }]);
    const xml = await partText(out, 'xl/worksheets/sheet1.xml');
    const view = /<sheetView [^>]*>/u.exec(xml)?.[0] ?? 'none';
    check(!view.includes('topLeftCell'), `row 40 would be the frozen one: ${view}`);
  });

  await step('xlsx: a date typed into a date cell stays a date', async () => {
    const out = await edit(sales, [{ kind: 'set_cell', cell: 'C2', value: '2027-01-05' }]);
    const xml = await partText(out, 'xl/worksheets/sheet1.xml');
    same(/<c r="C2".*?<\/c>/u.exec(xml)?.[0], '<c r="C2" s="2"><v>46392</v></c>', 'cell');
    expects({ cells: { 'Sales!C2': 'day 2027-01-05' } });
  });

  await step('xlsx: new rows take the look of the last one, dates included', async () => {
    const source = await file(
      'log.xlsx',
      await xlsx([
        {
          name: 'Log',
          rows:
            row(1, cell('A1', 'Item', 1), cell('B1', 'Price', 1), cell('C1', 'Due', 1)) +
            row(2, cell('A2', 'Tea'), cell('B2', 10, 3), cell('C2', 46_000, 2)),
        },
      ]),
    );
    const rows = [
      ['Rice', 4200.5, '2027-01-05'],
      ['=1+1', true, 'soon'],
    ];
    const out = await edit(source, [{ kind: 'append_rows', rows }]);
    const xml = await partText(out, 'xl/worksheets/sheet1.xml');
    check(/<c r="B3" s="3"><v>4200.5<\/v>/u.test(xml), 'style lost');
    check(!xml.includes('<f>'), 'typed text became a formula');
    expects({
      cells: {
        'Log!A3': 'Rice',
        'Log!B3': 4200.5,
        'Log!C3': 'day 2027-01-05',
        'Log!A4': '=1+1',
        'Log!C4': 'soon',
      },
    });
  });

  await step('xlsx: a new name is not contradicted by a stored formula result', async () => {
    const greeting = cell('B1', 'Dear Bob', 0, '&quot;Dear &quot;&amp;A1');
    const source = await file(
      'names.xlsx',
      await xlsx([{ name: 'S', rows: row(1, cell('A1', 'Bob'), greeting) }]),
    );
    const out = await edit(source, [{ kind: 'replace_text', find: 'Bob', replace: 'Ann' }]);
    const xml = await partText(out, 'xl/worksheets/sheet1.xml');
    check(!xml.includes('Bob'), 'Bob is still stored');
    expects({ cells: { 'S!A1': 'Ann', 'S!B1': 'Dear Ann' } });
  });

  await step('xlsx: a workbook this worker made can be edited, and converted again', async () => {
    const csv = await file('stock.csv', 'item,qty\nشاي,4\nأرز,6\n');
    const { files } = await job('data', [csv], 'xlsx');
    const out = await edit(files[0], [
      { kind: 'append_rows', rows: [['سكر', 9]] },
      { kind: 'set_cell', cell: 'B2', value: 5 },
    ]);
    const { files: back } = await job('data', [out], 'json');
    same(
      JSON.parse(await textOf(back[0])),
      [
        { item: 'شاي', qty: 5 },
        { item: 'أرز', qty: 6 },
        { item: 'سكر', qty: 9 },
      ],
      'rows',
    );
  });

  const unsupported = because('unsupported_structure');
  await refuses(
    'xlsx: rows are not added where a total would miss them',
    'UNSUPPORTED_SOURCE',
    () => tryEdit(sales, [{ kind: 'append_rows', rows: [['Oil', 5]] }]),
    unsupported,
  );
  await refuses(
    'xlsx: a value is not hidden under a merged cell',
    'UNSUPPORTED_SOURCE',
    async () => {
      const title = {
        name: 'S',
        rows: row(1, cell('A1', 'Title'), '<c r="B1"/>') + row(2, cell('A2', 1)),
        after: '<mergeCells count="1"><mergeCell ref="A1:C1"/></mergeCells>',
      };
      const source = await file('merged.xlsx', await xlsx([title]));
      return tryEdit(source, [{ kind: 'set_cell', cell: 'B1', value: 'lost' }]);
    },
    unsupported,
  );
  await refuses(
    'xlsx: the heading of a table is not changed behind its back',
    'UNSUPPORTED_SOURCE',
    async () => {
      const sheet = {
        name: 'S',
        rows:
          row(1, cell('A1', 'Name'), cell('B1', 'Amt')) + row(2, cell('A2', 'x'), cell('B2', 1)),
        after: '<tableParts count="1"><tablePart r:id="rId1"/></tableParts>',
      };
      const extra = {
        'xl/tables/table1.xml':
          '<table xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" id="1" name="T" displayName="T" ref="A1:B2"><autoFilter ref="A1:B2"/><tableColumns count="2"><tableColumn id="1" name="Name"/><tableColumn id="2" name="Amt"/></tableColumns></table>',
        'xl/worksheets/_rels/sheet1.xml.rels': make.rels([
          ['rId1', 'table', '../tables/table1.xml'],
        ]),
      };
      const source = await file('table.xlsx', await xlsx([sheet], { extra }));
      return tryEdit(source, [{ kind: 'set_cell', cell: 'A1', value: 'Client' }]);
    },
    unsupported,
  );
  for (const formula of ['=WEBSERVICE("http://evil.example/")', "=cmd|'/c calc'!A1"]) {
    await refuses(
      `xlsx: the formula ${formula.slice(1, 8)} is refused`,
      'REFUSED_UNSAFE',
      () => tryEdit(sales, [{ kind: 'set_cell', cell: 'D1', formula }]),
      because('unsafe_formula'),
    );
  }
  await refuses(
    'xlsx: a sheet locked with a password stays locked',
    'PROTECTED_CONTENT',
    async () => {
      const locked = {
        name: 'S',
        rows: row(1, cell('A1', 1)),
        after:
          '<sheetProtection algorithmName="SHA-512" hashValue="q8Yc" saltValue="aaaa" spinCount="100000" sheet="1" objects="1" scenarios="1"/>',
      };
      const source = await file('locked.xlsx', await xlsx([locked]));
      return tryEdit(source, [{ kind: 'set_cell', cell: 'A1', value: 2 }]);
    },
  );

  // ---------------------------------------------------------------- PowerPoint, in place

  const slideOf = (title, body, notes) => (slide) => {
    slide.addText(title, { x: 0.5, y: 0.3, w: 8, h: 1, bold: true, fontSize: 28, color: '1565C0' });
    slide.addText(body, { x: 0.5, y: 1.5, w: 8, h: 2, fontSize: 16, bullet: true });
    slide.addNotes(notes);
  };
  const deck = await file(
    'deck.pptx',
    await pptx([
      slideOf('Plan 2026', 'We grow', 'say hello to Hana'),
      slideOf('Layoffs plan', 'Secret list', 'never show this'),
      slideOf('Budget', 'Costs are 100', 'pause here'),
    ]),
  );

  await step('pptx: one slide changes and the other two do not', async () => {
    const out = await edit(deck, [
      { kind: 'replace_text', find: '100', replace: '250', slide: 3 },
      { kind: 'set_paragraph', anchor: 'Budget', text: 'Budget 2027', slide: 3 },
      { kind: 'insert_after', anchor: 'Costs are', text: 'Sales are 900', slide: 3 },
    ]);
    const [before, after] = [await partsOf(deck), await partsOf(out)];
    for (const name of ['ppt/slides/slide1.xml', 'ppt/slides/slide2.xml', 'ppt/theme/theme1.xml']) {
      check(before[name].equals(after[name]), `${name} changed`);
    }
    const slide = after['ppt/slides/slide3.xml'].toString('utf8');
    same(
      shown(slide).filter(Boolean),
      ['Budget 2027', 'Costs are 250', 'Sales are 900'],
      'slide 3',
    );
    same(slide.match(/<a:buChar/gu)?.length, 2, 'bullets');
    expects({ has: ['Budget 2027', 'Sales are 900', 'Layoffs plan'], pages: 3 });
  });

  await step('pptx: lines typed into a slide stay lines', async () => {
    const out = await edit(deck, [
      { kind: 'set_paragraph', anchor: 'We grow', text: 'We grow\nWe hire', slide: 1 },
      { kind: 'replace_text', find: 'Costs', replace: 'Our\ncosts', slide: 3 },
    ]);
    const [one, three] = [
      await partText(out, 'ppt/slides/slide1.xml'),
      await partText(out, 'ppt/slides/slide3.xml'),
    ];
    same(shown(one).filter(Boolean), ['Plan 2026', 'We grow\nWe hire'], 'slide 1');
    same(shown(three).filter(Boolean), ['Budget', 'Our\ncosts are 100'], 'slide 3');
    check(!/<a:r>(?:(?!<\/a:r>).)*<a:br/su.test(one + three), 'a break inside a run');
    expects({ has: ['We hire'], pages: 3 });
  });

  await step('pptx: a slide is taken out and nothing of it is left in the file', async () => {
    const out = await edit(deck, [], [{ type: 'pages', ranges: [{ from: 2, to: 2 }], drop: true }]);
    const all = Object.values(await partsOf(out))
      .map((bytes) => bytes.toString('utf8'))
      .join('');
    for (const words of ['Layoffs', 'Secret list', 'never show']) {
      check(!all.includes(words), `"${words}" is still inside`);
    }
    expects({ has: ['Plan 2026', 'Budget'], hasNot: ['Layoffs'], pages: 2 });
  });

  await step('pptx: slides are reordered and a title becomes Arabic', async () => {
    await edit(
      deck,
      [{ kind: 'replace_text', find: 'Plan 2026', replace: 'خطة العام' }],
      [{ type: 'reorder', order: [3, 1, 2] }],
    );
    expects({ pages: 3, order: ['Budget', 'خطة العام', 'Layoffs plan'] });
  });

  await step('pptx: a new table row is a row of its own', async () => {
    const rows = [
      ['Item', 'Price'],
      ['Tea', '10'],
    ];
    const bytes = await pptx([(slide) => slide.addTable(rows, { x: 1, y: 1, w: 6, fontSize: 14 })]);
    let id = 10_000;
    const numbered = await make.patch(bytes, {
      'ppt/slides/slide1.xml': (xml) =>
        xml.replaceAll('</a:tr>', () => {
          id += 1;
          return `<a:extLst><a:ext uri="{0D108BD9-81ED-4DB2-BD59-A6C34878D82A}"><a16:rowId xmlns:a16="http://schemas.microsoft.com/office/drawing/2014/main" val="${String(id)}"/></a:ext></a:extLst></a:tr>`;
        }),
    });
    const out = await edit(await file('table.pptx', numbered), [
      { kind: 'append_table_row', table: 1, cells: ['Rice', '20'] },
    ]);
    const xml = await partText(out, 'ppt/slides/slide1.xml');
    const ids = [...xml.matchAll(/rowId[^>]* val="(\d+)"/gu)].map((match) => match[1]);
    check(new Set(ids).size === ids.length, `a row id twice: ${ids.join(' ')}`);
    expects({ has: ['Rice', '20'], pages: 1 });
  });

  await refuses(
    'pptx: a slide that is not there is refused',
    'CONVERSION_FAILED',
    () => send(ENGINE, [deck], 'pptx', [{ type: 'pages', ranges: [{ from: 9, to: 9 }] }]),
    because('target_not_found'),
  );

  // ---------------------------------------------------------------- plans, limits, broken and hostile files

  await refuses(
    'an anchor in two places is never guessed',
    'CONVERSION_FAILED',
    async () => {
      const source = await file('twice.docx', await docx(['Note one', 'Note two']));
      return tryEdit(source, [{ kind: 'delete_paragraph', anchor: 'Note' }]);
    },
    because('target_ambiguous'),
  );
  await refuses(
    'words that are not in the file change nothing at all',
    'CONVERSION_FAILED',
    () => tryEdit(letter, [change, { kind: 'replace_text', find: 'quarterly', replace: 'x' }]),
    because('target_not_found'),
  );
  await refuses(
    'no plan and no operation is nothing to do',
    'CONVERSION_FAILED',
    () => send(ENGINE, [letter], 'docx'),
    because('nothing_to_change'),
  );
  for (const [name, text] of [
    ['not JSON', 'change the date please'],
    ['an unknown operation', '{"operations":[{"kind":"run_macro","name":"x"}]}'],
  ]) {
    await refuses(
      `a plan that is ${name} is refused`,
      'CONVERSION_FAILED',
      async () => send(ENGINE, [letter, await file('plan.json', text)], 'docx'),
      because('bad_plan'),
    );
  }
  await refuses(
    'the admin limit on operations holds',
    'LIMIT_EXCEEDED',
    () =>
      tryEdit(letter, [change, change, change], [], {
        settings: { 'office-edit.maxOperations': 2 },
      }),
    { limit: 'operations', got: 3 },
  );
  await refuses('the engine can be switched off', 'ENGINE_UNAVAILABLE', () =>
    tryEdit(letter, [change], [], { settings: { 'office-edit.enabled': false } }),
  );

  /** The letter with some parts changed, sent for the same small edit. */
  const tryBroken = async (name, changes) => {
    const bytes = Buffer.isBuffer(changes)
      ? changes
      : await make.patch(await bytesOf(letter), changes);
    return tryEdit(await file(`${name}.docx`, bytes), [change]);
  };
  await refuses(
    'a zip bomb is stopped at the unpacked size',
    'LIMIT_EXCEEDED',
    () => tryBroken('bomb', { 'word/media/big.bin': Buffer.alloc(300 * 1_048_576) }),
    { limit: 'inflatedBytes' },
  );
  await refuses('a file cut in half is called broken', 'SOURCE_CORRUPT', async () => {
    const whole = await bytesOf(letter);
    return tryBroken('half', whole.subarray(0, whole.length / 2));
  });
  await refuses('a picture called .docx is called broken', 'SOURCE_CORRUPT', () =>
    tryBroken('photo', Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.alloc(500)])),
  );
  await refuses('a locked (encrypted) document asks for its password', 'PASSWORD_REQUIRED', () =>
    tryBroken(
      'locked',
      Buffer.concat([Buffer.from('d0cf11e0a1b11ae1', 'hex'), Buffer.alloc(4096)]),
    ),
  );
  await refuses(
    'a Word file with macros is refused',
    'REFUSED_UNSAFE',
    () => tryBroken('macros', { 'word/vbaProject.bin': 'x' }),
    because('macro_or_active_content'),
  );
  const template = [['rId1', 'attachedTemplate', 'http://evil.example/t.dotm', 'External']];
  await refuses(
    'a Word file that loads a template from the internet is refused',
    'REFUSED_UNSAFE',
    () => tryBroken('remote', { 'word/_rels/settings.xml.rels': make.rels(template) }),
    because('external_link'),
  );
  await refuses(
    'a Word file with an entity bomb is refused',
    'SOURCE_CORRUPT',
    () =>
      tryBroken('entities', {
        'word/document.xml': (xml) =>
          xml.replace('<w:document', '<!DOCTYPE x [<!ENTITY a "aaaa">]><w:document'),
      }),
    because('unreadable_package'),
  );

  await formulaResults(kit, make, { edit });
  await mergeAndCompare(kit, make, { letter, deck, arabic, edit });

  // ---------------------------------------------------------------- Office to PDF is not offered

  for (const source of [letter, sales, deck]) {
    await refuses(`${source.format} to pdf: the worker says it cannot`, 'ENGINE_UNAVAILABLE', () =>
      send('office', [source], 'pdf'),
    );
    await refuses(
      `${source.format} to pdf: the edit engine makes no renamed file`,
      'UNSUPPORTED_FORMAT',
      () => send(ENGINE, [source], 'pdf', [dropAuthor]),
    );
  }
}
