/** The mail merge and document comparison half of office-edit.mjs. */
import { cell, row } from './office-edit.fixtures.mjs';

const merge = [{ type: 'mail_merge' }];
const together = [...merge, { type: 'merge' }];
const compare = [{ type: 'compare' }];

export async function mergeAndCompare(kit, make, { letter, deck, arabic, edit }) {
  const { step, refuses, check, file, job, send, textOf, load, expects } = kit;
  const { word, docx, xlsx, textBox, partsOf, partText, shown, same } = make;
  const { Paragraph, TextRun } = word;

  const guests = await file(
    'guests.csv',
    'Full Name,المدينة,Amount,Due\nMona Said,القاهرة,007,2027-01-05\nOmar <b>&,Giza,1200.50,2027-02-01\n"Lina\nHaddad",Rome,3,2027-03-01\n',
  );
  const invite = await file(
    'invite.docx',
    await docx(
      [
        new Paragraph({
          children: [
            new TextRun('Dear {{Full '),
            new TextRun({ text: 'Name}}', bold: true }),
            new TextRun(', you owe {{amount}} by {{ due }}.'),
          ],
        }),
        new Paragraph({
          bidirectional: true,
          children: [new TextRun({ text: 'المدينة: {{المدينة}}', rightToLeft: true })],
        }),
      ],
      {
        section: {
          headers: { default: new word.Header({ children: [new Paragraph('Our guest')] }) },
        },
      },
    ),
  );

  await step('merge: one Word letter per row, in a zip, with the values as written', async () => {
    const { files } = await job('mail-merge', [invite, guests], 'zip', merge);
    const letters = await partsOf(files[0]);
    same(
      Object.keys(letters),
      ['1-Mona Said.docx', '2-Omar _b__.docx', '3-Lina_Haddad.docx'],
      'names',
    );
    const texts = [];
    for (const bytes of Object.values(letters)) {
      texts.push(shown((await make.open(bytes))['word/document.xml'].toString('utf8')));
    }
    same(
      texts,
      [
        ['Dear Mona Said, you owe 007 by 2027-01-05.', 'المدينة: القاهرة'],
        ['Dear Omar <b>&, you owe 1200.50 by 2027-02-01.', 'المدينة: Giza'],
        ['Dear Lina\nHaddad, you owe 3 by 2027-03-01.', 'المدينة: Rome'],
      ],
      'letters',
    );
  });

  await step('merge: one Word file with a page for each row, all alike', async () => {
    const { files } = await job('mail-merge', [guests, invite], 'docx', together);
    const xml = await partText(files[0], 'word/document.xml');
    same(xml.match(/Dear /gu)?.length, 3, 'letters');
    expects({ has: ['Mona Said', 'Rome'], pages: 3, everyPageStarts: 'Our guest Dear' });
  });

  await step('merge: one Word file of a letter that is a table keeps a page per row', async () => {
    const box = (text) => new word.TableCell({ children: [new Paragraph(text)] });
    const table = new word.Table({
      rows: [new word.TableRow({ children: [box('To'), box('{{Full Name}}')] })],
    });
    const source = await file('card.docx', await docx([table]));
    await job('mail-merge', [source, guests], 'docx', together);
    expects({ has: ['Mona Said'], pages: 3, everyPageStarts: 'To' });
  });

  await step('merge: separate Word files when they fit', async () => {
    const { files } = await job('mail-merge', [invite, guests], 'docx', merge);
    same(files.length, 3, 'files');
  });

  await step('merge: Excel dates and amounts read as people write them', async () => {
    const heads = [
      cell('A1', 'Full Name'),
      cell('B1', 'المدينة'),
      cell('C1', 'Amount'),
      cell('D1', 'Due'),
    ];
    // 0.1 + 0.2 as Excel stores it; it shows 0.3.
    const sum = '<c r="C2"><v>0.30000000000000004</v></c>';
    const rows =
      row(1, ...heads) +
      row(2, cell('A2', 'Omar'), cell('B2', 'Giza'), sum, cell('D2', 46_392, 2)) +
      row(3, cell('A3', 'Mona'), cell('B3', 'Cairo'), cell('C3', 1500), cell('D3', 46_392.5, 2)) +
      row(4, '<c r="A4" s="1"/>', '<c r="B4" s="1"/>', '<c r="C4" s="1"/>', '<c r="D4" s="1"/>');
    const table = await file('guests.xlsx', await xlsx([{ name: 'S', rows }]));
    const { files } = await job('mail-merge', [invite, table], 'docx', together);
    same(
      shown(await partText(files[0], 'word/document.xml')).filter((text) =>
        text.startsWith('Dear'),
      ),
      ['Dear Omar, you owe 0.3 by 2027-01-05.', 'Dear Mona, you owe 1500 by 2027-01-05 12:00.'],
      'letters (the empty row is not a guest)',
    );
  });

  await step('merge: a semicolon table in Windows Arabic fills a text template', async () => {
    const text = 'الاسم;المبلغ\nمنى;1,5\nعمر;2\n';
    const table = await file('ar.csv', load('iconv-lite').encode(text, 'win1256'));
    const template = await file('sms.txt', 'مرحبا {{الاسم}}، الرصيد {{المبلغ}}');
    const { files } = await job('mail-merge', [template, table], 'txt', together);
    same(await textOf(files[0]), 'مرحبا منى، الرصيد 1,5\n\f\nمرحبا عمر، الرصيد 2', 'text');
  });

  await step('merge: values cannot become markup in a web page', async () => {
    const template = await file(
      'mail.html',
      '<!doctype html><html><head><title>Hi</title></head><body><p>Dear {{Full Name}}</p></body></html>',
    );
    const { files } = await job('mail-merge', [template, guests], 'html', together);
    const html = await textOf(files[0]);
    check(html.includes('Omar &lt;b&gt;&amp;') && !html.includes('Omar <b>'), html);
    same(html.match(/<body/gu)?.length, 1, 'bodies');
  });

  await step('merge: a field in a text box and in the header is filled', async () => {
    const source = await file(
      'boxed.docx',
      await docx(['Hello', 'End'], {
        section: {
          headers: { default: new word.Header({ children: [new Paragraph('For {{Full Name}}')] }) },
        },
        changes: {
          'word/document.xml': (xml) =>
            xml.replace('</w:p>', `</w:p>${textBox('City {{المدينة}}')}`),
        },
      }),
    );
    const { files } = await job('mail-merge', [source, guests], 'docx', merge);
    const all = Object.values(await partsOf(files[0]))
      .map((bytes) => bytes.toString('utf8'))
      .join('');
    check(!all.includes('{{') && all.includes('For Mona Said'), 'a field is still open');
    same(all.match(/City القاهرة/gu)?.length, 2, 'text box copies');
  });

  await step('merge: Word merge fields and a JSON table', async () => {
    const mark = (type) => `<w:r><w:fldChar w:fldCharType="${type}"/></w:r>`;
    const field = `<w:p><w:r><w:t xml:space="preserve">Dear </w:t></w:r>${mark('begin')}<w:r><w:instrText xml:space="preserve"> MERGEFIELD Full_Name \\* MERGEFORMAT </w:instrText></w:r>${mark('separate')}<w:r><w:rPr><w:b/></w:rPr><w:t>«Full_Name»</w:t></w:r>${mark('end')}</w:p>`;
    const source = await file(
      'fields.docx',
      await docx(['X'], {
        changes: { 'word/document.xml': (xml) => xml.replace(/<w:p>.*?<\/w:p>/su, () => field) },
      }),
    );
    const people = [{ 'Full Name': 'Zoë' }, { 'Full Name': '張偉' }];
    const table = await file('people.json', JSON.stringify(people));
    const { files } = await job('mail-merge', [source, table], 'docx', together);
    const xml = await partText(files[0], 'word/document.xml');
    same(
      shown(xml)
        .map((text) => text.trim())
        .filter(Boolean),
      ['Dear Zoë', 'Dear 張偉'],
      'letters',
    );
    check(!xml.includes('MERGEFIELD') && /<w:b\/>(?:(?!<w:r>).)*Zoë/su.test(xml), 'field or look');
    expects({ has: ['Dear Zoë', '張偉'], pages: 2 });
  });

  await step('merge: a row without a value is named, the rest is delivered', async () => {
    const table = await file('gap.csv', 'Full Name,Amount\nMona,1\nOmar,\n,\nLina,3\n,\n');
    const template = await file('t.md', '# {{Full Name}}\n\n{{Amount}}\n');
    const reply = await job('mail-merge', [template, table], 'zip', merge);
    same(
      reply.missed?.map((miss) => miss.errorParams?.row),
      [2],
      'missed rows',
    );
    same(Object.keys(await partsOf(reply.files[0])), ['1-Mona.md', '3-Lina.md'], 'files');
  });

  await refuses(
    'merge: a field that is no column is named',
    'UNSUPPORTED_SOURCE',
    async () => send('mail-merge', [await file('t.txt', 'Hi {{Phone}}'), guests], 'txt', merge),
    { reason: 'unknown_field', fields: 'Phone' },
  );
  await refuses(
    'merge: a template without fields is refused',
    'UNSUPPORTED_SOURCE',
    () => send('mail-merge', [letter, guests], 'docx', merge),
    { reason: 'no_placeholders' },
  );
  await refuses(
    'merge: the admin limit on rows holds, nothing is cut',
    'LIMIT_EXCEEDED',
    () =>
      send('mail-merge', [invite, guests], 'zip', merge, {
        settings: { 'convert.mailMerge.maxRows': 2 },
      }),
    { limit: 'rows', got: 3, max: 2 },
  );
  await refuses('merge: PDF letters are refused, not faked', 'UNSUPPORTED_FORMAT', () =>
    send('mail-merge', [invite, guests], 'pdf', merge),
  );

  // ---------------------------------------------------------------- two documents compared

  const second = await file(
    'letter-2.docx',
    await docx([
      new Paragraph({ text: 'Service agreement', heading: word.HeadingLevel.HEADING_1 }),
      'This agreement is with Nile Foods from 1 May. Nile Foods pays monthly.',
      'First item',
      'Second item',
      'Third item',
    ]),
  );
  for (const format of ['docx', 'html', 'md']) {
    await step(`compare: two Word files to ${format}`, async () => {
      const { files } = await job('compare', [letter, second], format, compare);
      const text =
        format === 'docx'
          ? shown(await partText(files[0], 'word/document.xml')).join('\n')
          : await textOf(files[0]);
      check(text.includes('Nile Foods') && text.includes('Third item'), text.slice(0, 400));
      if (format === 'docx') expects({ has: ['Third item', 'Nile Foods'] });
    });
  }
  await step('compare: the report about Arabic files is in Arabic, right to left', async () => {
    const changed = await edit(arabic, [
      { kind: 'replace_text', find: '5 مايو', replace: '9 يونيو' },
    ]);
    const { files } = await job('compare', [arabic, changed], 'docx', compare, { locale: 'ar' });
    const xml = await partText(files[0], 'word/document.xml');
    check(/<w:bidi(?:\/| )/u.test(xml) && xml.includes('يونيو'), 'direction or change missing');
    expects({ has: ['يونيو'] });
  });
  await step('compare: two workbooks show the cell that changed', async () => {
    // Without totals: a result that an edit took out is not there to compare.
    const rows =
      row(1, cell('A1', 'Item'), cell('B1', 'Price')) + row(2, cell('A2', 'Tea'), cell('B2', 10));
    const prices = await file('prices.xlsx', await xlsx([{ name: 'S', rows }]));
    const changed = await edit(prices, [{ kind: 'set_cell', cell: 'B2', value: 110 }]);
    const { files } = await job('compare', [prices, changed], 'md', compare);
    const text = await textOf(files[0]);
    check(/\b110\b/u.test(text) && /\b10\b/u.test(text), text);
  });
  await step('compare: two decks show the slide text that changed', async () => {
    const changed = await edit(deck, [
      { kind: 'replace_text', find: 'Costs are 100', replace: 'Costs are 9' },
    ]);
    const { files } = await job('compare', [deck, changed], 'txt', compare);
    check((await textOf(files[0])).includes('Costs are 9'), 'change missing');
  });
}
